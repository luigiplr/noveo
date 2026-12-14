// Asks the app to show the chat (App.tsx listens), from code outside React: fx asking the person
// a question, whose card lives in the chat while the terminal view is open.
const EVENT = "noveo:show-chat";

export const showChat = () => window.dispatchEvent(new Event(EVENT));
export const onShowChat = (f: () => void) => {
  window.addEventListener(EVENT, f);
  return () => window.removeEventListener(EVENT, f);
};
