import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";

// Observe native objects only in the test page, without changing SDP, ICE, tracks or stats.
function observe() {
  window.calls = [];
  window.inputs = [];
  window.shares = [];
  window.sockets = [];
  window.events = [];
  window.RTCPeerConnection = class extends RTCPeerConnection {
    constructor(...args) { super(...args); window.calls.push(this); }
  };
  window.WebSocket = class extends WebSocket {
    constructor(...args) {
      super(...args);
      window.sockets.push(this);
      this.addEventListener("message", e => window.events.push(JSON.parse(e.data)));
    }
  };
  const devices = navigator.mediaDevices;
  const display = devices.getDisplayMedia.bind(devices);
  devices.getDisplayMedia = async constraints => {
    const media = await display(constraints);
    window.shares.push(...media.getTracks());
    return media;
  };
  const acquire = devices.getUserMedia.bind(devices);
  devices.getUserMedia = async constraints => {
    const media = await acquire(constraints);
    window.inputs.push(...media.getTracks());
    return media;
  };
}

async function connected(page, count) {
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    const result = await page.evaluate(async n => {
      const report = [];
      const peers = window.calls.filter(p => p.signalingState !== "closed");
      const tiles = [...document.querySelectorAll('.tile[data-self="false"] video')];
      if (peers.length !== n || tiles.length !== n) return false;
      if (!tiles.every(v => !v.muted && v.srcObject?.getTracks().length === 2 && v.videoWidth && v.currentTime > 0)) return false;
      for (const pc of peers) {
        if (pc.connectionState !== "connected") return false;
        const stats = [...(await pc.getStats()).values()];
        if (!stats.some(r => r.type === "inbound-rtp" && r.kind === "video" && r.framesDecoded >= 10)
          || !stats.some(r => r.type === "inbound-rtp" && r.kind === "audio" && r.bytesReceived > 0)
          || !stats.some(r => r.type === "outbound-rtp" && r.kind === "video" && r.framesEncoded > 0)
          || !stats.some(r => r.type === "outbound-rtp" && r.kind === "audio" && r.bytesSent > 0)) return false;
        const inbound = stats.filter(r => r.type === "inbound-rtp");
        const total = (kind, key) => inbound.filter(r => r.kind === kind).reduce((sum,r) => sum + (r[key] || 0), 0);
        report.push({state: pc.connectionState, audioBytes: total("audio","bytesReceived"),
          videoBytes: total("video","bytesReceived"), framesDecoded: total("video","framesDecoded")});
      }
      return report;
    }, count);
    if (result) {
      assert.equal(result.length, count);
      return result;
    }
    await wait(150);
  }
  const diagnostic = await page.evaluate(async () => ({
    peers: window.calls.map(pc => [pc.connectionState, pc.signalingState, pc.iceConnectionState]),
    media: await Promise.all(window.calls.map(async pc => ({
      senders: pc.getSenders().map(s => s.track && [s.track.kind,s.track.readyState,s.track.enabled]),
      stats: [...(await pc.getStats()).values()].filter(s => ["inbound-rtp","outbound-rtp"].includes(s.type))
        .map(s => [s.type,s.kind,s.bytesReceived ?? s.bytesSent,s.framesDecoded ?? s.framesEncoded])
    }))),
    video: [...document.querySelectorAll("video")].map(v => [v.videoWidth, v.currentTime, v.paused]),
  }));
  assert.fail("Timed out waiting for decoded audio/video " + JSON.stringify(diagnostic));
}

async function simultaneous(page, name = "Alex Morgan") {
  const sample = async () => page.evaluate(async name => {
    const camera = [...document.querySelectorAll('.tile[data-self="false"] video')].find(v => v.ariaLabel === name);
    const screen = document.querySelector(".screen-tile video");
    if (!screen?.videoWidth || !camera?.videoWidth || !screen.muted || camera.muted) return null;
    const [cam, mic, display] = [camera.srcObject.getVideoTracks()[0], camera.srcObject.getAudioTracks()[0],
      screen.srcObject.getVideoTracks()[0]];
    if (!cam || !display || !mic || cam === display || screen.srcObject.getAudioTracks().length) return null;
    const pc = window.calls.find(pc => pc.connectionState === "connected" &&
      [cam,mic,display].every(track => pc.getReceivers().some(r => r.track === track && !track.muted)));
    if (!pc) return null;
    const stats = [...(await pc.getStats()).values()];
    const value = (track,key) => stats.filter(r => r.type === "inbound-rtp" && r.trackIdentifier === track.id)
      .reduce((sum,r) => sum + (r[key] || 0),0);
    return {camera: value(cam,"framesDecoded"), screen: value(display,"framesDecoded"), audio: value(mic,"bytesReceived")};
  }, name);
  let first;
  for (let n = 0; n < 80; n++) {
    const current = await sample();
    if (first && current && Object.keys(first).every(k => current[k] > first[k])) {
      console.log("Simultaneous inbound frames and audio bytes OK", first, current);
      return;
    }
    if (current && !first) first = current;
    await wait(180);
  }
  assert.fail("Missing concurrent remote camera, screen or audio " + JSON.stringify(first));
}

async function stopped(page) {
  await page.waitForFunction(() => window.inputs.length >= 2 && window.inputs.every(t => t.readyState === "ended")
    && window.shares.every(t => t.readyState === "ended")
    && window.calls.length && window.calls.every(pc => pc.signalingState === "closed")
    && window.sockets.every(ws => ws.readyState === WebSocket.CLOSED));
}

async function track(page, kind, enabled) {
  await page.waitForFunction(({kind, enabled}) => {
    const local = document.querySelector('.tile[data-self="true"] video')?.srcObject;
    const input = local?.getTracks().find(t => t.kind === kind);
    return input?.readyState === "live" && input.enabled === enabled &&
      window.calls.some(pc => pc.connectionState === "connected" && pc.getSenders().some(s => s.track === input));
  }, {kind, enabled});
}

export async function verifyMedia({host, guest, newPage, origin, click, see, button, dialog, capture}) {
  const third = await newPage(true);
  const pages = [host, guest, third];
  for (const page of pages) await page.addInitScript(observe);
  async function consent(page) {
    await click(page, "Use microphone and camera");
    await page.waitForFunction(() => {
      const local = document.querySelector('.tile[data-self="true"] video');
      return local?.muted && local.videoWidth > 0 && local.srcObject?.getTracks().length === 2;
    });
  }
  await host.goto(origin);
  await click(host, "New meeting");
  await see(button(host, "Use microphone and camera"));
  assert.equal(await host.evaluate(() => window.inputs.length), 0);
  await capture(host, "permission");
  await consent(host);
  const id = new URL(host.url()).searchParams.get("id");
  const invite = origin + "/join/?meeting=" + id;
  async function join(page, name, late = false) {
    await page.goto(invite);
    await page.getByLabel("Display name").fill(name);
    await click(dialog(page), "Join");
    if (!late) return consent(page);
    await click(page, "Continue without microphone and camera");
    await page.waitForFunction(() => window.calls.length === 2 &&
      window.calls.every(pc => pc.connectionState === "connected"));
    assert.equal(await page.evaluate(() => window.inputs.length), 0);
    await click(page, "Audio");
    await track(page, "audio", true);
    await click(page, "Video");
    await track(page, "video", true);
  }
  await join(guest, "Casey Lee");
  console.log("Two-way media", await Promise.all([connected(host, 1), connected(guest, 1)]));
  for (const p of [host,guest]) {
    const scheme = await p.evaluate(() => new URL(window.sockets.at(-1).url).protocol);
    assert.equal(scheme, origin.startsWith("https") ? "wss:" : "ws:");
    const cookies = await p.context().cookies();
    assert.equal(cookies.find(c => c.name === "sessionid").httpOnly, true);
    for (const name of ["sessionid","csrftoken"]) {
      assert.equal(cookies.find(c => c.name === name).secure, scheme === "wss:");
    }
  }
  console.log("Same-origin cookies and signaling scheme OK", origin);
  await capture(host, "two-person");
  for (const [name, kind] of [["Audio","audio"], ["Video","video"]]) {
    await click(guest, name);
    await track(guest, kind, false);
    if (kind === "video") await see(host.locator('.tile[data-self="false"] .avatar'));
    await click(guest, name);
    await track(guest, kind, true);
  }
  for (const page of [host, guest]) await click(page.getByRole("main"), "Chat");
  const message = "Ready <b>for the demo</b>?";
  await host.getByLabel("Message", {exact: true}).fill(message);
  await click(host, "Send message");
  await see(guest.getByText(message, {exact: true}));
  assert.equal(await guest.locator(".chat-history article div b").count(), 0);
  await guest.getByLabel("Message", {exact: true}).fill("Yes, I can hear you.");
  await guest.getByLabel("Message", {exact: true}).press("Enter");
  await see(host.getByText("Yes, I can hear you."));
  await see(host.locator("article time"));
  await host.locator(".tools button").first().click();
  const chatBox = guest.getByLabel("Message", {exact:true});
  await chatBox.fill("x".repeat(1001));
  assert.equal((await chatBox.inputValue()).length, 1000);
  await chatBox.fill("");
  assert.equal(await button(guest, "Send message").isDisabled(), true);
  await capture(host, "live-chat");
  await guest.evaluate(() => {
    const target = window.events.filter(e => e.type === "roster").at(-1).participants.find(p => p.is_host).id;
    for (const frame of [{type:"mute_all"}, {type:"remove", target}]) window.sockets.at(-1).send(JSON.stringify(frame));
  });
  await guest.waitForFunction(() => window.events.filter(e => e.code === "host_only").length === 2);
  await track(host, "audio", true);
  await click(host, "Mute All");
  await track(guest, "audio", false);
  await track(host, "audio", true);
  await see(host.locator(".person").filter({hasText:"Casey Lee"}).getByLabel("Muted", {exact:true}));
  await click(guest, "Audio");
  await track(guest, "audio", true);
  console.log("Track toggles, text rendering, chat, forged actions and host mute OK");

  await click(guest, "Raise Hand");
  await see(host.locator(".person").filter({hasText:"Casey Lee"}).getByLabel("Hand raised"));
  await click(guest, "React");
  await click(guest, "Applause");
  await see(host.locator('.tile[data-self="false"]').getByLabel("Applause"));
  await see(guest.locator('.tile[data-self="true"]').getByLabel("Applause"));
  await capture(host, "reactions");
  await click(guest, "Lower Hand");
  await host.getByLabel("Hand raised").first().waitFor({state:"detached"});
  await guest.getByLabel("Meeting view").selectOption("speaker");
  await see(guest.locator(".featured .tile"));
  await click(guest, "Pin Casey Lee");
  await see(guest.locator('.featured [data-self="true"]'));
  await click(guest, "Unpin Casey Lee");
  await guest.getByLabel("Meeting view").selectOption("gallery");
  await guest.locator(".featured").waitFor({state:"detached"});
  await guest.getByLabel("Meeting view").selectOption("auto");
  await click(guest.getByRole("main"), "More");
  await click(dialog(guest), "Settings");
  for (const label of ["Camera","Microphone"]) {
    const select = dialog(guest).getByLabel(label, {exact:true});
    await select.locator("option").nth(1).waitFor({state:"attached"});
    const alternative = await select.evaluate(el => [...el.options].filter(o => o.value && !o.selected).at(-1)?.value);
    if (alternative) {
      const kind = label === "Camera" ? "video" : "audio";
      await select.selectOption(alternative);
      await guest.waitForFunction(({kind, alternative}) => window.calls.some(pc => pc.getSenders().some(s =>
        s.track?.kind === kind && s.track.getSettings().deviceId === alternative)), {kind, alternative});
      console.log("Switched device OK", label);
    }
  }
  // A local preview alone would miss capture devices that produce no encoded frames.
  const received = () => host.evaluate(async () => {
    const pc = window.calls.find(p => p.connectionState === "connected");
    const rows = [...(await pc.getStats()).values()].filter(r => r.type === "inbound-rtp");
    return {frames: rows.find(r => r.kind === "video" && r.framesDecoded)?.framesDecoded,
      bytes: rows.find(r => r.kind === "audio")?.bytesReceived};
  });
  const before = await received();
  await wait(1200);
  const after = await received();
  assert.ok(after.frames > before.frames && after.bytes > before.bytes, "New devices transmit video and audio");
  console.log("Media after device switch OK", before, after);
  await capture(guest, "settings");
  await click(guest, "Done");
  await host.getByLabel("Applause").waitFor({state:"detached"});
  for (const label of ["Thumbs up", "Heart", "Laughter", "Surprise", "Celebration"]) {
    await click(guest, "React");
    await click(guest, label);
    await see(host.locator('.tile[data-self="false"]').getByLabel(label));
    await wait(1100);
  }
  console.log("All six reactions, expiry, hands, settings, speaker pin and gallery OK");

  await click(host, "Share");
  await host.waitForFunction(() => window.shares[0]?.readyState === "live"
    && window.calls.some(pc => pc.getSenders().some(s => s.track === window.shares[0])));
  await see(guest.getByText(/Sharing screen/));
  // Before the first display frame Chrome can report the viewport as the capture size.
  await host.waitForFunction(() => {
    const preview = document.querySelector('.screen-tile video');
    if (!preview) return false;
    const track = window.shares[0];
    const {width, height} = track.getSettings();
    return preview.srcObject?.getVideoTracks()[0] === track && preview.readyState >= 2
      && preview.videoWidth === width && preview.videoHeight === height;
  });
  const dimensions = await host.evaluate(() => {
    const {width,height} = window.shares[0].getSettings();
    return {width,height};
  });
  await guest.waitForFunction(({width,height}) => {
    const video = document.querySelector('.screen-tile video');
    return video && video.videoWidth === width && video.videoHeight === height;
  }, dimensions);
  console.log("Remote display capture", dimensions);
  await track(host, "video", true);
  await track(host, "audio", true);
  await simultaneous(guest);
  await capture(guest, "screen-share");
  await guest.getByLabel("Meeting view").selectOption("gallery");
  await see(guest.locator('[data-view="gallery"] .screen-tile'));
  await guest.getByLabel("Meeting view").selectOption("speaker");
  await click(guest, "Pin Casey Lee");
  await see(guest.locator('.featured [data-self="true"]'));
  await guest.getByLabel("Meeting view").selectOption("presentation");
  await see(guest.locator(".featured .screen-tile"));
  await click(host, "Video");
  await track(host, "video", false);
  await see(guest.locator('.tile[data-self="false"] .avatar'));
  await see(guest.locator(".screen-tile video"));
  await click(host, "Video");
  await simultaneous(guest);
  await click(host, "Stop Share");
  await track(host, "video", true);
  await host.waitForFunction(() => window.shares[0].readyState === "ended");
  await click(host, "Share");
  await see(button(host, "Stop Share"));
  // Exercise the ended listener independently of the toolbar. No native picker interaction.
  await host.evaluate(() => {
    const track = window.shares[1];
    track.stop();
    track.dispatchEvent(new Event("ended"));
  });
  await track(host, "video", true);
  await see(button(host, "Share"));
  console.log("Share stop, synthetic ended event and camera restoration OK");

  await click(host, "Share");
  await see(button(host, "Stop Share"));
  await join(third, "Jordan Park");
  await simultaneous(third);
  console.log("Three-way mesh", await Promise.all(pages.map(p => connected(p, 2))));
  await see(host.getByText("Participants (3)"));
  await capture(host, "three-person");
  await third.setViewportSize({width:390,height:844});
  await third.waitForFunction(() => {
    const screen = document.querySelector(".featured .screen-tile")?.getBoundingClientRect();
    const cameras = [...document.querySelectorAll(".tile")].map(tile => tile.getBoundingClientRect());
    return screen && screen.height > 135 && screen.width <= innerWidth && cameras.length === 3 &&
      cameras.every(rect => rect.top >= screen.bottom && rect.right <= innerWidth);
  });
  await capture(third, "mobile-media");
  await click(third, "Leave");
  await click(third, "Leave Meeting");
  await see(third.getByText("Active meetings"));
  await stopped(third);
  await see(host.getByText("Participants (2)"));
  await join(third, "Jordan Park", true);
  await Promise.all(pages.map(p => connected(p, 2)));
  await click(host, "Stop Share");
  await click(third, "Share");
  await simultaneous(host, "Jordan Park");
  await click(host, "Remove Jordan Park");
  await click(host, "Remove participant");
  await see(third.getByText(/host removed you/));
  await stopped(third);
  const denied = await third.evaluate(meeting => new Promise(resolve => {
    const ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws/meetings/" + meeting + "/");
    ws.onopen = () => resolve(false);
    ws.onclose = () => resolve(true);
  }), id);
  assert.ok(denied);
  await see(host.getByText("Participants (2)"));
  console.log("Leave, rejoin, removal, socket rejection and cleanup OK");
  await host.locator(".screen-tile").waitFor({state:"detached"});
  await click(host, "Share");
  await simultaneous(guest);
  await guest.evaluate(() => window.sockets.at(-1).close());
  await guest.waitForFunction(() => window.sockets.length === 2);
  await Promise.all([connected(host, 1), connected(guest, 1)]);
  await simultaneous(guest);
  console.log("Socket reconnect and peer replacement OK");
  await click(host, "Raise Hand");
  await see(guest.getByLabel("Hand raised"));
  await host.evaluate(() => window.sockets.at(-1).close());
  await host.waitForFunction(() => window.sockets.length === 2);
  await Promise.all([connected(host, 1), connected(guest, 1)]);
  await simultaneous(guest);
  await see(guest.locator('.tile[data-self="false"] .raised'));
  await click(host, "Lower Hand");
  await guest.locator(".raised").waitFor({state:"detached"});
  console.log("Presenter reconnect restored live camera, display, audio and hand OK");
  await click(host, "End");
  await click(host, "End Meeting for All");
  await see(guest.getByText("Meeting ended.", {exact:true}));
  await Promise.all([stopped(host), stopped(guest)]);
  console.log("End-for-all closes all peer connections, sockets and tracks OK");

  const deniedPage = await newPage();
  await deniedPage.routeWebSocket("**/ws/meetings/**", route => route.close());
  await deniedPage.goto(origin);
  await click(deniedPage, "New meeting");
  await click(deniedPage, "Use microphone and camera");
  await see(deniedPage.getByText(/Access denied/));
  await see(deniedPage.locator(".avatar"));
  await see(deniedPage.getByText(/Reconnecting to live/));
  const fallback = await deniedPage.waitForResponse(r => r.url().endsWith("/room/"));
  assert.equal(fallback.status(), 200);
  await click(deniedPage, "End");
  await click(deniedPage, "End Meeting for All");
  await see(deniedPage.getByText("Upcoming meetings"));
  console.log("Permission denial, blocked socket, REST polling and continued room use OK");
}
