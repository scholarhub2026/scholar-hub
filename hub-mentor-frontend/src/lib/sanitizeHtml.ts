/**
 * Mentor bios are rich text written by mentors and shown to visitors and admins,
 * so they must never be able to carry scripts. Only the formatting the bio editor
 * produces survives; every other tag is unwrapped (or dropped) and every other
 * attribute removed.
 */
const ALLOWED = new Set([
  "P", "BR", "STRONG", "B", "EM", "I", "U", "S", "A", "SPAN",
  "UL", "OL", "LI", "H1", "H2", "H3", "BLOCKQUOTE", "PRE", "CODE",
]);
/** Dropped together with their content. */
const DROPPED = "script,style,iframe,object,embed,template,noscript,svg,math,form,link,meta,base";

const cleanAttributes = (el: Element) => {
  const href = el.tagName === "A" ? el.getAttribute("href") ?? "" : "";
  const quillClasses = [...el.classList].filter((c) => c.startsWith("ql-"));
  for (const { name } of [...el.attributes]) el.removeAttribute(name);

  if (quillClasses.length) el.className = quillClasses.join(" ");
  if (/^(https?:|mailto:|tel:)/i.test(href.trim())) {
    el.setAttribute("href", href.trim());
    el.setAttribute("target", "_blank");
    el.setAttribute("rel", "noopener noreferrer nofollow");
  }
};

export const sanitizeHtml = (html?: string | null): string => {
  if (!html) return "";
  // DOMParser documents are inert: nothing loads or runs while we clean up.
  const { body } = new DOMParser().parseFromString(html, "text/html");
  body.querySelectorAll(DROPPED).forEach((el) => el.remove());
  // Deepest first, so unwrapped children have already been cleaned.
  for (const el of [...body.querySelectorAll("*")].reverse()) {
    if (ALLOWED.has(el.tagName)) cleanAttributes(el);
    else el.replaceWith(...el.childNodes);
  }
  return body.innerHTML;
};
