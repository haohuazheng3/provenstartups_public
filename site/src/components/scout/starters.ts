/**
 * Scout 的起手问题(悬浮条空白态、首页的介绍区共用)。
 * 六个各代表一种用法 —— 找、比、拿自己的想法对照、排计划、拼新点子、看规律 —— 让人一眼看出它不只是"出点子"。
 */
export const SCOUT_STARTERS: { label: string; text: string }[] = [
  { label: "Find", text: "Which businesses in the library got their first 100 customers without paid ads, and how?" },
  { label: "Compare", text: "Compare the Chrome extensions in the library: price, channel, and how long they took to reach revenue." },
  { label: "Pressure-test", text: "I want to build an AI receptionist for dental clinics. What does the library say about that market, and where would it break?" },
  { label: "Plan", text: "I have 10 hours a week and $500. Give me a 30-day plan modelled on a case that started the same way." },
  { label: "Invent", text: "I'm a designer who can't code. Give me three new ideas that combine patterns already proven in the library." },
  { label: "Patterns", text: "What do the cases with third-party verified revenue have in common that the unproven ones don't?" },
];

/** 页面上任何地方想打开 Scout(可带一句预填的话):派发这个事件,悬浮条自己接 */
export const SCOUT_OPEN_EVENT = "ps-scout-open";

export function openScout(text?: string) {
  window.dispatchEvent(new CustomEvent(SCOUT_OPEN_EVENT, { detail: { text: text ?? "" } }));
}
