import type { ComponentChildren } from "preact";
import { openPage, type SettingsPage } from "../store";
import { Button, useDragScroll } from "./controls";
import { Icon, type IconName } from "./Icon";

/** A page inside Settings: the way back, its name, and what belongs to it on the right. */
export function Page({ title, back = null, actions, children, fixed }: { title: string; back?: SettingsPage | null; actions?: ComponentChildren; children: ComponentChildren; /** the content scrolls by itself */ fixed?: boolean }) {
  const list = useDragScroll();
  return (
    <div class="subpage">
      <header class="full-head"><Button icon="back" tone="quiet" label="Back" onPress={() => openPage(back)} /><h2 class="one-line">{title}</h2>{actions}</header>
      {fixed ? children : <div class="scroll" ref={list}>{children}</div>}
    </div>
  );
}

/** One line of a settings list. With onPress the whole line is the button. */
export function Line({ icon, name, about, children, onPress, off }: { icon?: IconName; name: string; about?: string; children?: ComponentChildren; onPress?: () => void; off?: boolean }) {
  const inside = <>{icon && <Icon name={icon} size={30} />}<span class="line-name"><b>{name}</b>{about && <span>{about}</span>}</span><span class="line-value">{children}</span>{onPress && <Icon name="next" size={26} />}</>;
  return onPress ? <button type="button" class="line" disabled={off} onClick={onPress}>{inside}</button> : <div class="line">{inside}</div>;
}
