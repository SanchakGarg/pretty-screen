import { useEffect, useState } from "preact/hooks";
import type { WifiNetwork } from "../../logic/contract";
import { Button, Failed, Overlay } from "../parts/controls";
import { Icon, WifiBars } from "../parts/Icon";
import { Page } from "../parts/Page";
import { TypeIn } from "../parts/TypeIn";
import { useHost, useP, words } from "../store";

const NEW_ADDRESS = "The printer may get a new address, and other devices then need it.";

export function WifiPage() {
  const host = useHost();
  const [found, setFound] = useState<WifiNetwork[] | null>(null), [looking, setLooking] = useState(false), [failed, setFailed] = useState<string | null>(null);
  const [picked, setPicked] = useState<WifiNetwork | null>(null);
  const ip = useP((s) => s.network.ip);
  const look = async (scan: boolean) => {
    setLooking(true);
    try { setFound(await host.wifi(scan)); setFailed(null); } catch (e) { setFailed(words(e)); }
    setLooking(false);
  };
  // What is already known shows at once; the slow look round follows by itself.
  useEffect(() => { void look(false).then(() => look(true)); }, [host]);
  const close = (changed?: boolean) => { setPicked(null); if (changed) void look(false); };
  const joined = found?.filter((n) => n.joined) ?? [], others = found?.filter((n) => !n.joined) ?? [];
  return (
    <Page title="Wi-Fi" actions={<Button icon="restart" off={looking} onPress={() => void look(true)}>{looking ? "Looking" : "Look again"}</Button>}>
      {!found ? (failed && !looking ? <Failed text={failed} onAgain={() => void look(true)} /> : <p class="empty dim">Looking for networks</p>) : <>
        {failed && <p class="bad">{failed}</p>}
        {found.length === 0 && <p class="empty dim">No networks in range</p>}
        {joined.length > 0 && <h3 class="list-name">Connected</h3>}
        {joined.length > 0 && <div class="card ruled lines">{joined.map((n) => (
          <div class="line joined" key={n.ssid}><WifiBars bars={n.bars} /><span class="line-name"><b>{n.ssid}</b><span>Connected{ip && `, ${ip}`}</span></span>{n.secure && <Icon name="lock" size={20} />}</div>
        ))}</div>}
        {others.length > 0 && <h3 class="list-name">Other networks</h3>}
        {others.length > 0 && <div class="card ruled lines">{others.map((n) => (
          <button type="button" class="line" key={n.ssid} onClick={() => setPicked(n)}><WifiBars bars={n.bars} /><span class="line-name"><b>{n.ssid}</b></span><span class="line-value">{n.enterprise ? "Campus login" : n.saved ? "Saved" : n.secure ? "" : "Open"}</span>{n.secure && <Icon name="lock" size={20} />}</button>
        ))}</div>}
      </>}
      {picked && (picked.enterprise ? <CannotJoin network={picked} onClose={close} /> : <Join network={picked} onClose={close} />)}
    </Page>
  );
}

function CannotJoin({ network, onClose }: { network: WifiNetwork; onClose: () => void }) {
  return (
    <Overlay label="This network can't be joined" onClose={onClose}>
      <h2>{network.ssid} can't be joined from here</h2>
      <div class="sheet-text"><p>It asks for a campus or company login, which this screen can't give. Choose a network with a password of its own.</p></div>
      <div class="answers"><Button big tone="main" onPress={onClose}>OK</Button></div>
    </Overlay>
  );
}

/** Saved and open networks join with one yes. The rest ask for the password, which stays in place when it was wrong. */
function Join({ network: { ssid, secure, saved }, onClose }: { network: WifiNetwork; onClose: (changed?: boolean) => void }) {
  const host = useHost();
  const [typing, setTyping] = useState(secure && !saved), [forgetting, setForgetting] = useState(false);
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null);
  const run = async (action: Promise<void>) => {
    setBusy(true); setProblem(null);
    try { await action; onClose(true); } catch (e) { setProblem(words(e)); setBusy(false); }
  };
  if (typing) return <TypeIn title={`Password for ${ssid}`} secret min={8} max={63} doneText="Join" busy={busy ? `Joining ${ssid}` : null} problem={problem} note={NEW_ADDRESS} onDone={(password) => void run(host.joinWifi(ssid, password))} onClose={() => onClose()} />;
  if (forgetting) return (
    <Overlay label="Forget this network?" onClose={() => !busy && setForgetting(false)}>
      <h2>Forget {ssid}?</h2>
      <div class="sheet-text">{problem ? <p class="bad">{problem}</p> : <p>Joining it again will need the password.</p>}</div>
      <div class="answers"><Button big off={busy} onPress={() => setForgetting(false)}>Keep it</Button><Button big tone="danger" off={busy} onPress={() => void run(host.forgetWifi(ssid))}>Forget</Button></div>
    </Overlay>
  );
  return (
    <Overlay label={`Join ${ssid}`} onClose={() => !busy && onClose()}>
      <h2>Join {ssid}?</h2>
      <div class="sheet-text">{problem ? <p class="bad">{problem}</p> : <p>{busy ? "Joining. This can take half a minute." : NEW_ADDRESS}</p>}</div>
      <div class="answers">
        <Button big off={busy} onPress={() => onClose()}>Cancel</Button>
        {saved && (problem ? <Button big off={busy} onPress={() => { setProblem(null); setTyping(true); }}>Type the password</Button> : <Button big off={busy} onPress={() => setForgetting(true)}>Forget</Button>)}
        <Button big tone="main" off={busy} onPress={() => void run(host.joinWifi(ssid))}>{busy ? "Joining" : problem ? "Try again" : "Join"}</Button>
      </div>
    </Overlay>
  );
}
