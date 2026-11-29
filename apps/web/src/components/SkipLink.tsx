import type { MouseEvent } from "react";

/**
 * The first stop for a keyboard: jumps past the navbar to the page's `<main>`.
 * Hidden until it has focus.
 */
const SkipLink = () => {
  const skip = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    const main = document.querySelector("main");
    if (!main) return;
    main.setAttribute("tabindex", "-1");
    main.focus();
  };

  return (
    <a
      href="#main"
      onClick={skip}
      className="sr-only rounded-lg bg-brand-secondary px-4 py-3 font-outfit text-body font-semibold text-white no-underline focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-1000"
    >
      Skip to content
    </a>
  );
};

export default SkipLink;
