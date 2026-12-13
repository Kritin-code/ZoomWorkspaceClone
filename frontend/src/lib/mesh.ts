// Connection IDs change on every reconnect. One side of each pair always
// creates the offer. Two permanent senders let devices change without new offers.
export type Signal =
  | {type: "offer" | "answer"; sender: string; sdp: string}
  | {type: "ice"; sender: string; candidate: RTCIceCandidateInit};

export interface Remote {
  status: RTCPeerConnectionState;
  stream: MediaStream;
}

type Emit = (event: object) => void;

class Peer {
  private pc: RTCPeerConnection;
  private stream = new MediaStream();
  private queued: RTCIceCandidateInit[] = [];
  private pending = Promise.resolve();
  private local: MediaStream;
  private initiator: boolean;

  constructor(self: string, private id: string, iceServers: RTCIceServer[], local: MediaStream,
    private send: Emit, private update: (remote: Remote) => void) {
    const pc = this.pc = new RTCPeerConnection({iceServers});
    this.local = local;
    this.initiator = self < id;
    pc.onicecandidate = ({candidate}) => {
      if (candidate?.candidate) send({type: "ice", to: id, candidate: candidate.toJSON()});
    };
    pc.onconnectionstatechange = () => this.report();
    pc.ontrack = ({track}) => {
      this.stream.addTrack(track);
      this.report();
    };
    if (this.initiator) {
      for (const kind of ["audio", "video"]) pc.addTransceiver(kind, {direction: "sendrecv"});
      this.enqueue(async () => {
        await this.attach();
        await this.describe(await pc.createOffer());
      });
    }
    this.report();
  }

  private report() {
    this.update({status: this.pc.connectionState, stream: this.stream});
  }

  private enqueue(work: () => Promise<void>) {
    this.pending = this.pending.then(async () => {
      if (this.pc.signalingState !== "closed") await work();
    }).catch(() => {
      if (this.pc.signalingState === "closed") return;
      this.close();
      this.update({status: "failed", stream: this.stream});
    });
  }

  private async describe(description: RTCSessionDescriptionInit) {
    await this.pc.setLocalDescription(description);
    if (this.pc.localDescription && this.pc.signalingState !== "closed") {
      this.send({type: description.type, to: this.id, sdp: this.pc.localDescription.sdp});
    }
  }

  private async attach() {
    await Promise.all(this.pc.getTransceivers().map(async t => {
      const track = this.local.getTracks().find(track => track.kind === t.receiver.track.kind);
      t.direction = "sendrecv";
      if (t.sender.track !== (track ?? null)) await t.sender.replaceTrack(track ?? null);
    }));
  }

  publish(stream: MediaStream) {
    this.local = stream;
    this.enqueue(() => this.attach());
  }

  receive(signal: Signal) {
    this.enqueue(async () => {
      const pc = this.pc;
      if (signal.type === "ice") {
        if (pc.remoteDescription) await pc.addIceCandidate(signal.candidate);
        else if (this.queued.length < 64) this.queued.push(signal.candidate);
        return;
      }
      if (pc.remoteDescription || (signal.type === "offer") === this.initiator) return;
      await pc.setRemoteDescription({type: signal.type, sdp: signal.sdp});
      for (const candidate of this.queued.splice(0)) await pc.addIceCandidate(candidate);
      if (signal.type === "offer") {
        await this.attach();
        await this.describe(await pc.createAnswer());
      }
    });
  }

  close() {
    this.pc.ontrack = this.pc.onicecandidate = this.pc.onconnectionstatechange = null;
    this.pc.close();
    this.stream.getTracks().forEach(track => track.stop());
  }
}

export class Mesh {
  private peers = new Map<string, Peer>();
  private remote: Record<string, Remote> = {};
  constructor(private self: string, private ice: RTCIceServer[], private send: Emit,
    private update: (remote: Record<string, Remote>) => void) {}

  sync(ids: string[], local: MediaStream) {
    for (const [id, peer] of this.peers) {
      if (!ids.includes(id)) {
        peer.close();
        this.peers.delete(id);
        delete this.remote[id];
      }
    }
    for (const id of ids) {
      if (id === this.self || this.peers.has(id)) continue;
      this.peers.set(id, new Peer(this.self, id, this.ice, local, this.send, state => {
        this.remote[id] = state;
        this.update({...this.remote});
      }));
    }
    this.update({...this.remote});
  }

  publish(stream: MediaStream) {
    this.peers.forEach(peer => peer.publish(stream));
  }

  receive(signal: Signal) {
    this.peers.get(signal.sender)?.receive(signal);
  }

  close() {
    this.peers.forEach(peer => peer.close());
    this.peers.clear();
  }
}
