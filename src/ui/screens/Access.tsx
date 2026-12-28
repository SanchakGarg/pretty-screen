import { useEffect, useState } from "preact/hooks";
import type { Access } from "../../logic/contract";
import { Button, Confirm, Failed } from "../parts/controls";
import { Page } from "../parts/Page";
import { act, useHost } from "../store";

export function useAccess() {
  const host = useHost();
  const [access, setAccess] = useState<Access | null>(null), [failed, setFailed] = useState(false);
  const read = () => { setFailed(false); return host.access().then(setAccess, () => setFailed(true)); };
  useEffect(() => { void read(); }, [host]);
  return { access, failed, read, setAccess };
}

/** In groups of four, so it can be read out and typed without losing the place. */
export function Code({ code }: { code: string }) {
  return <span class="code" aria-label={code}>{(code.match(/.{1,4}/g) ?? []).map((part, i) => <span key={i}>{part}</span>)}</span>;
}

export function AccessPage() {
  const host = useHost();
  const { access, failed, read, setAccess } = useAccess();
  const [asking, setAsking] = useState(false), [busy, setBusy] = useState(false);
  const renew = async () => { setAsking(false); setBusy(true); await act(host.newCode().then(setAccess)); setBusy(false); };
  return (
    <Page title="Access code" fixed actions={access && <Button icon="restart" off={busy} onPress={() => setAsking(true)}>{busy ? "Making a new code" : "New code"}</Button>}>
      {failed ? <Failed text="Could not read the access code" onAgain={() => void read()} /> : !access ? <p class="empty dim">Reading the code</p> : (
        <section class="card access">
          <Code code={access.code} />
          <p class="dim">Another program needs this code to read and control the printer over MQTT.</p>
          <dl class="pairs"><dt>Address</dt><dd>{access.address}</dd><dt>Port</dt><dd>{access.port}</dd><dt>User</dt><dd>{access.user}</dd><dt>Serial</dt><dd>{access.serial}</dd></dl>
        </section>
      )}
      {asking && <Confirm title="Make a new code?" yes="New code" danger onNo={() => setAsking(false)} onYes={() => void renew()}><p>Every program that uses the old code is cut off until it gets the new one.</p></Confirm>}
    </Page>
  );
}
