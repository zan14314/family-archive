export const $ = id => document.getElementById(id);
export const uncertain = record => ['inferred', 'hypothesis', 'lead'].includes(record.status);

export function element(tag, content = '', parent) {
  const item = document.createElement(tag);
  item.textContent = content;
  parent?.append(item);
  return item;
}
