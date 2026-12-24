export type Child = Node | string | number | null | undefined | false;
type Handlers = Record<string, (e: Event) => void>;
type Live = Element & { _on?: Handlers };

/** Builds an element. Text is always inserted as text, so files cannot inject markup. */
export function h(tag: string, props: Record<string, unknown> = {}, ...children: (Child | Child[])[]): HTMLElement { return fill(document.createElement(tag), props, children) as HTMLElement; }
export function svg(tag: string, props: Record<string, unknown> = {}, ...children: (Child | Child[])[]): SVGElement { return fill(document.createElementNS('http://www.w3.org/2000/svg', tag), props, children) as SVGElement; }
function fill(el: Element, props: Record<string, unknown>, children: (Child | Child[])[]): Element {
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false || v === null) continue;
    if (k.startsWith('on')) listen(el, k.slice(2), v as (e: Event) => void);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(typeof c === 'number' ? String(c) : c);
  return el;
}
/** Handlers live in a map on the element, so an update can replace them without touching the element. */
function listen(el: Live, type: string, fn: (e: Event) => void): void {
  el._on ??= {};
  if (!(type in el._on)) el.addEventListener(type, (e) => el._on?.[type]?.(e));
  el._on[type] = fn;
}

/** Updates `from` to match `to` in place. The field being typed in, open sections and scroll positions are left alone. */
export function morph(from: Element, to: Element): void {
  for (const a of [...from.attributes]) if (!to.hasAttribute(a.name) && a.name !== 'open') from.removeAttribute(a.name);
  for (const a of [...to.attributes]) if (from.getAttribute(a.name) !== a.value && !(a.name === 'open' && from.localName === 'details')) from.setAttribute(a.name, a.value);
  const live = from as Live, next = (to as Live)._on ?? {};
  for (const type of Object.keys(live._on ?? {})) if (!(type in next)) delete live._on![type];
  for (const [type, fn] of Object.entries(next)) listen(live, type, fn);
  children(from, to);
  const typing = document.activeElement === from;
  if (from instanceof HTMLInputElement && to instanceof HTMLInputElement) { if (from.type === 'checkbox' || from.type === 'radio') from.checked = to.hasAttribute('checked'); else if (!typing && from.value !== to.value) from.value = to.value; }
  if (from instanceof HTMLTextAreaElement && to instanceof HTMLTextAreaElement && !typing && from.value !== to.value) from.value = to.value;
  if (from instanceof HTMLSelectElement && to instanceof HTMLSelectElement && from.value !== to.value) from.value = to.value;
}
const keyOf = (n: Node) => (n instanceof Element ? n.getAttribute('data-key') : null);
const alike = (a: Node, b: Node) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b);
function children(from: Element, to: Element): void {
  let at = from.firstChild;
  for (const want of [...to.childNodes]) {
    let match: ChildNode | null = null;
    const key = keyOf(want);
    if (at && alike(at, want)) match = at;
    else if (key) match = [...from.childNodes].find((n) => alike(n, want)) ?? null;
    if (!match) { from.insertBefore(want, at); continue; }
    if (match !== at) from.insertBefore(match, at);
    if (match instanceof Element) morph(match, want as Element); else if (match.nodeValue !== want.nodeValue) match.nodeValue = want.nodeValue;
    at = match.nextSibling;
  }
  while (at) { const next = at.nextSibling; at.remove(); at = next; }
}
