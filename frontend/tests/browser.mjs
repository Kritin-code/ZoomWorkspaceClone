// Run after npm run build. Uses an isolated database and separate browser cookies.
import { verifyMedia } from "./media.mjs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, existsSync, unlinkSync, rmdirSync, readFileSync } from "node:fs";
import { randomBytes, createHash, X509Certificate } from "node:crypto";
import { setDefaultCACertificates } from "node:tls";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const tls = process.argv.includes("--tls");
const origin = (tls ? "https" : "http") + "://localhost:8015";
const media = process.argv.includes("--media");
const output = resolve("../artifacts/phase4");
const backend = resolve("../backend");
const python = resolve(process.platform === "win32" ? "../.venv/Scripts/python.exe" : "../.venv/bin/python");
const dist = resolve("out");
for (const page of ["", "join", "meeting", "calendar"]) {
  assert.ok(existsSync(join(dist, page, "index.html")), "Build the static export first.");
  const html = readFileSync(join(dist, page, "index.html"), "utf8");
  const files = [...html.matchAll(/(?:href|src)="(\/_next\/static\/[^"?]+)/g)];
  assert.ok(files.length > 0);
  for (const [,path] of files) {
    assert.ok(existsSync(join(dist,path)), "Missing asset " + path);
    if (path.endsWith(".js")) assert.doesNotMatch(readFileSync(join(dist,path), "utf8"),
      /localhost:(3000|8000)|ws:\/\/localhost/);
  }
}
assert.ok(!await fetch("http://localhost:8015/api/health/", {redirect:"manual"}).catch(() => undefined), "Port 8015 must be free.");
const temp = mkdtempSync(join(tmpdir(), "workplace-browser-"));
const db = join(temp, "test.sqlite3");
const env = {...process.env, DJANGO_ENV: "development", DJANGO_DEBUG: "0", SQLITE_PATH: db,
  FRONTEND_ORIGIN: origin, FRONTEND_DIST: dist, STUN_URL: "", TURN_URL: ""};
const key = join(temp, "localhost.key");
const cert = join(temp, "localhost.pem");
const tlsArgs = [];
const flags = [];
function prepareTls() {
  const bundled = "C:/Program Files/Git/usr/bin/openssl.exe";
  const openssl = existsSync(bundled) ? bundled : "openssl";
  execFileSync(openssl, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", key, "-out", cert],
    {windowsHide: true, stdio: "pipe"});
  const pem = readFileSync(cert, "utf8");
  setDefaultCACertificates([pem]);
  const publicKey = new X509Certificate(pem).publicKey.export({type:"spki",format:"der"});
  flags.push("--ignore-certificate-errors-spki-list=" + createHash("sha256").update(publicKey).digest("base64"));
  tlsArgs.push("--ssl-keyfile", key, "--ssl-certfile", cert);
  env.DJANGO_ENV = "production";
  env.DJANGO_SECRET_KEY = randomBytes(64).toString("hex");
}
const options = {env, cwd: backend, windowsHide: true};
const manage = (...args) => execFileSync(python, ["manage.py", ...args], {...options, encoding: "utf8"});
let server, browser, host, guest, permissionBrowser;
const errors = [];
const button = (page, name) => page.getByRole("button", {name, exact: true});
const dialog = page => page.getByRole("dialog");
const see = locator => locator.first().waitFor({state: "visible"});
const click = (page, name) => button(page, name).click();
async function capture(page, name) {
  await page.screenshot({path: join(output, name + ".png"), animations: "disabled"});
}

async function newPage(allowMedia = false) {
  if (media && !allowMedia) {
    permissionBrowser ??= await chromium.launch({channel: process.env.BROWSER_CHANNEL || "chrome",
      headless: true, args: [...flags, "--use-fake-device-for-media-stream"]});
  }
  const context = await (media && !allowMedia ? permissionBrowser : browser).newContext({
    viewport: {width: 1892, height: 987}, timezoneId: "Asia/Kolkata",
    permissions: ["clipboard-read", "clipboard-write", ...(allowMedia ? ["camera", "microphone"] : [])],
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", request => {
    if (!request.url().startsWith(origin)) errors.push("Unexpected network destination");
  });
  return page;
}

async function workflows() {
  host = await newPage();
  guest = await newPage();
  await host.goto(origin);
  await see(host.getByText("Sprint planning", {exact: true}));
  await see(host.getByText("Team retrospective"));
  await capture(host, "dashboard");
  const search = host.getByRole("searchbox");
  await search.fill("Sprint");
  await search.press("Enter");
  await see(host.getByText(/Results for/));
  assert.equal(await host.getByText("Team retrospective").count(), 0);
  await host.getByRole("link",{name:"Clear",exact:true}).click();
  await see(host.getByText("Team retrospective"));
  console.log("Dashboard and sample meetings OK");

  await click(host, "Join");
  await capture(host, "join");
  await host.getByLabel("Meeting ID or invitation link").fill("invalid");
  await host.getByLabel("Display name").fill("Test host");
  await click(dialog(host), "Join");
  await see(dialog(host).getByRole("alert").filter({hasText:"Expected 11 digits."}));
  await click(host, "Cancel");
  await click(host, "New meeting");
  await see(host.locator(".tile"));
  await click(host, "Continue without microphone and camera");
  assert.match(host.url(), /\/meeting\/\?id=\d{11}$/);
  await capture(host, "meeting-room");
  await click(host, "Invite");
  await click(host, "Copy invitation link");
  const invite = await host.evaluate(() => navigator.clipboard.readText());
  const id = new URL(host.url()).searchParams.get("id");
  assert.match(manage("shell", "-c", "from meetings.models import Meeting; print(Meeting.objects.filter(status='active', visits__left_at=None).count())"), /\b1\s*$/);
  assert.equal(invite, origin + "/join/?meeting=" + id);
  await click(host, "Copy meeting ID");
  assert.equal(await host.evaluate(() => navigator.clipboard.readText()), id);
  await click(host, "Close");
  await host.reload();
  await see(host.locator(".tile"));
  await see(dialog(host).getByRole("button",{name:"Use microphone and camera"}));
  await capture(host,"media");
  await click(host,"Continue without microphone and camera");
  await click(host.getByRole("main"),"More");
  await capture(host,"more");
  await click(host,"Close");
  console.log("Validation, instant room, clipboard and refresh OK");

  await guest.goto(invite);
  await guest.getByLabel("Display name").fill("Casey Lee");
  await click(dialog(guest), "Join");
  await see(guest.locator(".tile"));
  await click(guest, "Continue without microphone and camera");
  assert.equal(await button(guest,"End").count(), 0);
  assert.equal(await button(guest,"Host tools").count(), 0);
  await see(host.locator(".tile").filter({hasText: "Casey Lee"}));
  await host.locator(".tools button").first().click();
  await see(host.getByText("Participants (2)"));
  assert.equal(await host.locator(".person").count(),2);
  await capture(host, "participants");
  await click(host.getByRole("main"), "Chat");
  await capture(host, "chat");
  await click(host, "Host tools");
  await capture(host, "host-tools");
  await click(guest, "Leave");
  assert.equal(await button(guest,"End Meeting for All").count(),0);
  await click(guest, "Leave Meeting");
  await see(guest.getByText("Active meetings"));
  await click(guest, "Join");
  await guest.getByLabel("Meeting ID or invitation link").fill(invite);
  await guest.getByLabel("Display name").fill("Casey Lee");
  await click(dialog(guest), "Join");
  await see(guest.locator(".tile"));
  await click(guest, "Continue without microphone and camera");
  await click(host,"End");
  await capture(host, "end-confirmation");
  await click(host, "End Meeting for All");
  await see(guest.getByText("Meeting ended.", {exact: true}));
  await see(host.getByText("Instant meeting", {exact: true}));
  assert.match(manage("shell","-c","from meetings.models import ParticipantVisit; print(ParticipantVisit.objects.filter(meeting__seed_key=None, left_at__isnull=False).count())"), /\b3\s*$/);
  console.log("Independent guest, panels, roster, leave, rejoin, remote end and history OK");

  await click(host, "Schedule");
  await capture(host, "schedule");
  const title = "Design walkthrough";
  await host.getByLabel("Meeting topic").fill(title);
  await host.getByLabel("Description").fill("Discuss the next prototype.");
  await host.getByLabel("Time zone").selectOption("Asia/Kolkata");
  await host.getByLabel("Duration in minutes").fill("45");
  await click(host, "Save");
  await see(dialog(host).getByText(title, {exact:true}));
  await click(host, "Copy invitation link");
  const scheduledInvite = await host.evaluate(() => navigator.clipboard.readText());
  assert.notEqual(scheduledInvite, invite);
  await click(host, "Close");
  await host.reload();
  const row = host.locator(".meeting-row").filter({hasText:title});
  await see(row);
  await row.click();
  await click(host, "Edit");
  await host.getByLabel("Duration in minutes").fill("60");
  await click(host, "Save");
  await see(dialog(host).getByText("1 hr"));
  await click(host, "Close");
  await host.getByRole("link",{name:"Calendar",exact:true}).click();
  const event = host.locator(".event").filter({hasText:title});
  await see(event);
  await capture(host, "calendar");
  await host.reload();
  await see(event);
  const before = await event.first().locator("span").innerText();
  await host.locator(".calendar-side select").selectOption("UTC");
  await host.waitForFunction(old => {
    const current = document.querySelector(".event[title='Design walkthrough'] span");
    return current && current.innerText !== old;
  },before);
  await host.locator(".calendar-side select").selectOption("Asia/Kolkata");
  await see(event.filter({hasText:before}));
  await click(host, "Next");
  await event.first().waitFor({state:"detached"});
  await click(host, "Previous");
  await see(event);
  await guest.goto(scheduledInvite);
  await guest.getByLabel("Display name").fill("Casey");
  await click(dialog(guest), "Join");
  await see(guest.getByText(/Waiting for the host/));
  await event.first().click();
  await click(host, "Start");
  await see(host.locator(".tile"));
  await click(host, "Continue without microphone and camera");
  await click(dialog(guest), "Join");
  await see(guest.locator(".tile"));
  await click(guest, "Continue without microphone and camera");
  await click(host, "End");
  await click(host, "End Meeting for All");
  await see(guest.getByText("Meeting ended.", {exact:true}));
  await guest.goto(scheduledInvite);
  await guest.getByLabel("Display name").fill("Casey");
  await click(dialog(guest), "Join");
  await see(dialog(guest).getByRole("alert").filter({hasText:"ended"}));
  console.log("Schedule, edit, dashboard/calendar persistence, guest waiting and terminal states OK");

  await host.setViewportSize({width:390,height:844});
  await see(host.getByText("Upcoming meetings"));
  await capture(host,"mobile-home");
  await host.getByRole("link",{name:"Calendar",exact:true}).click();
  await see(host.locator(".event"));
  await capture(host,"mobile-calendar");
  await host.getByRole("link",{name:"Home",exact:true}).click();
  await click(host,"Schedule");
  await host.getByLabel("Meeting topic").fill("Cancel this appointment");
  await capture(host,"mobile-schedule");
  await click(host,"Save");
  await click(host,"Cancel meeting");
  await click(host,"Cancel meeting");
  await dialog(host).waitFor({state:"detached"});
  await see(host.getByText("Sprint planning"));
  assert.equal(await host.getByText("Cancel this appointment").count(),0);
  await click(host,"New meeting");
  await see(host.locator(".tile"));
  await click(host, "Continue without microphone and camera");
  await capture(host,"mobile-room");
  await click(host,"End");
  await click(host,"End Meeting for All");
  await see(host.getByText("Upcoming meetings"));
  await host.setViewportSize({width:900,height:700});
  await host.context().setOffline(true);
  await click(host,"New meeting");
  await see(host.getByRole("alert"));
  await host.context().setOffline(false);
  await host.reload();
  await see(host.getByText("Sprint planning"));
  await capture(host,"tablet-home");
  assert.deepEqual(errors,[]);
  console.log("Mobile cancellation and room OK. No uncaught page errors.");
}

try {
  mkdirSync(output,{recursive:true});
  if (tls) prepareTls();
  manage("migrate","--noinput");
  manage("seed_meetings");
  server = spawn(python,["-m","uvicorn","config.asgi:application","--host","localhost","--port","8015","--ws","websockets-sansio","--ws-max-size","65536","--log-level","warning","--no-access-log", ...tlsArgs],{...options,stdio:"inherit"});
  for (let i=0; i<50; i++) {
    if (server.exitCode !== null) throw Error("Local ASGI process stopped.");
    if (await fetch(origin+"/api/health/").then(r=>r.ok).catch(()=>false)) break;
    await wait(150);
  }
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "chrome", headless: true,
    args: media ? [...flags, "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] : flags,
  });
  if (media) {
    host = await newPage(true);
    guest = await newPage(true);
    await verifyMedia({host, guest, newPage, origin, click, see, button, dialog, capture});
    assert.deepEqual(errors, []);
  } else await workflows();
} catch (error) {
  if (host) await capture(host,"failure-host");
  if (guest) await capture(guest,"failure-guest");
  console.error(errors);
  throw error;
} finally {
  await permissionBrowser?.close();
  await browser?.close();
  if (server && server.exitCode === null) {
    const exit = once(server,"exit");
    server.kill();
    await exit;
  }
  // Windows sometimes retains the SQLite handle briefly after process exit.
  for (let attempt = 0; ; attempt++) {
    try {
      for (const suffix of ["","-wal","-shm","-journal"]) if (existsSync(db+suffix)) unlinkSync(db+suffix);
      for (const path of [key,cert]) if (existsSync(path)) unlinkSync(path);
      rmdirSync(temp);
      break;
    } catch (error) {
      if (attempt >= 30 || !["EPERM", "EBUSY", "ENOTEMPTY"].includes(error.code)) throw error;
      await wait(100);
    }
  }
}
