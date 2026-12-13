import { useEffect, useRef, useState } from "react";
import { Pin, PinOff } from "lucide-react";
import { type Person, type useConference } from "@/hooks/useConference";
import { Tile } from "./RoomPanels";

export type ViewMode = "auto" | "gallery" | "speaker" | "presentation";

function Screen({stream, name}: {stream?: MediaStream; name: string}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current!;
    video.srcObject = stream ?? null;
    return () => { video.srcObject = null; };
  }, [stream]);
  return <div className="screen-tile">
    <video ref={ref} muted playsInline autoPlay aria-label={name + " shared screen"}/>
    <span>{name}’s screen</span>
  </div>;
}

export default function RoomCanvas({people, call, view}: {
  people: Person[]; call: ReturnType<typeof useConference>; view: ViewMode;
}) {
  const [speaker, setSpeaker] = useState("");
  const [pinnedTile, setPinnedTile] = useState<{mode: ViewMode; id: string}>();
  const screens = people.filter(p => p.sharing);
  const mode = view === "speaker" ? "speaker" : screens.length && view !== "gallery" ? "presentation" : "gallery";
  const pin = pinnedTile?.mode === mode ? pinnedTile.id : "";

  useEffect(() => {
    if (mode !== "speaker") return;
    const timer = setInterval(() => {
      let loudest = 0.025;
      let id = "";
      for (const [key, remote] of Object.entries(call.remote)) {
        const level = remote.audioLevel();
        if (level > loudest) {
          loudest = level;
          id = key;
        }
      }
      if (id) setSpeaker(id);
    }, 900);
    return () => clearInterval(timer);
  }, [mode, call.remote]);

  const active = people.find(p => p.connection === speaker && p.audio)
    ?? people.find(p => !p.is_self && p.audio) ?? people.find(p => !p.is_self) ?? people[0];
  const tiles = [
    ...screens.map(p => ({
      id: "screen-" + p.id, name: p.display_name + " screen",
      content: <Screen name={p.display_name} stream={p.is_self ? call.screen : call.remote[p.connection || ""]?.screen}/>,
    })),
    ...people.map(p => {
      const remote = p.connection ? call.remote[p.connection] : undefined;
      return {id: p.id, name: p.display_name, content:
        <Tile person={p} remote={remote} retry={call.reconnect} emoji={call.emojis[p.connection || ""]}
          stream={p.is_self ? call.local : remote?.stream}/>};
    }),
  ];
  const pinned = tiles.find(t => t.id === pin);
  const main = pinned?.id || (mode === "presentation" ? tiles[0]?.id : active?.id);
  const focused = mode !== "gallery" && tiles.length > 1;
  return <div className={"canvas " + (focused ? "stage-layout" : "")} data-view={mode}
    style={{"--side-count": tiles.length - 1, gridTemplateColumns: focused ? undefined : `repeat(${Math.ceil(Math.sqrt(tiles.length))}, minmax(0,1fr))` } as React.CSSProperties}>
    {tiles.map(tile => <div key={tile.id} className={"media-slot" + (focused && tile.id === main ? " featured" : "")}>
      {tile.content}
      {focused && <button className="pin" title={pin === tile.id ? "Unpin" : "Pin to main view"}
        aria-label={(pin === tile.id ? "Unpin " : "Pin ") + tile.name} aria-pressed={pin === tile.id}
        onClick={() => setPinnedTile(pin === tile.id ? undefined : {mode, id: tile.id})}>
        {pin === tile.id ? <PinOff size={16}/> : <Pin size={16}/>}
      </button>}
    </div>)}
  </div>;
}
