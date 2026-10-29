"use client";
import { useEffect, useState } from "react";

const controls = ".reader-header, .reader-footer, .book-chat-toggle, .book-search-toggle";

export function useReaderControls(bookId?: string) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    setHidden(false);
    if (!bookId) return;
    let timer: ReturnType<typeof setTimeout>;
    const idle = () => {
      // Never fade an active conversation, selection, dialog or keyboard target.
      const focused = document.activeElement;
      const interacting = document.querySelector('[role="dialog"], .book-chat-panel, .reader-selection-actions')
        || (focused?.matches(":focus-visible") && focused.closest(controls))
        || (matchMedia("(hover: hover)").matches && Array.from(document.querySelectorAll(controls)).some(element => element.matches(":hover")));
      if (interacting) { timer = setTimeout(idle, 3000); return; }
      setHidden(true);
    };
    const reveal = () => { setHidden(false); clearTimeout(timer); timer = setTimeout(idle, 3000); };
    reveal();
    window.addEventListener("pointermove", reveal, { passive: true });
    window.addEventListener("pointerdown", reveal, { passive: true });
    window.addEventListener("keydown", reveal);
    document.addEventListener("focusin", reveal);
    document.addEventListener("focusout", reveal);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", reveal); window.removeEventListener("pointerdown", reveal);
      window.removeEventListener("keydown", reveal); document.removeEventListener("focusin", reveal); document.removeEventListener("focusout", reveal);
    };
  }, [bookId]);
  return hidden;
}
