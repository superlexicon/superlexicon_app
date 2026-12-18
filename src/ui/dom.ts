/**
 * Elements of the screens the app writes itself (D2): made against the page, with no library,
 * as the client's own storefront makes them.
 */

/** An element, with its class and its text. */
export function node<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  if (text) element.textContent = text;
  return element;
}

/** A link. */
export function link(className: string, href: string, text: string): HTMLAnchorElement {
  const anchor = node('a', className, text);
  anchor.href = href;
  return anchor;
}

/** A button that does nothing until pressed. */
export function button(className: string, text: string, onClick: () => void): HTMLButtonElement {
  const control = node('button', className, text);
  control.type = 'button';
  control.addEventListener('click', onClick);
  return control;
}

/** One line of a list of facts: a name and its value. The value is returned, to be changed later. */
export function fact(list: HTMLElement, label: string, value: string): HTMLElement {
  const line = node('div', 'fact');
  const data = node('dd', '', value);
  line.append(node('dt', '', label), data);
  list.append(line);
  return data;
}
