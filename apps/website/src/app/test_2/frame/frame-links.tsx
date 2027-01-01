"use client";

import { useEffect } from "react";

export function FrameLinks() {
  useEffect(() => {
    const host = window.top;
    if (!host || host === window) return;

    const openSiteLink = (event: MouseEvent) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const link = (event.target as Element).closest("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target || link.hasAttribute("download")) return;
      const href = link.getAttribute("href");
      if (!href || !href.startsWith("/") || href.startsWith("//")) return;

      // Keep same-page hash links within the preview, and open other site pages normally.
      event.preventDefault();
      host.location.assign(link.href);
    };

    document.addEventListener("click", openSiteLink, true);
    return () => document.removeEventListener("click", openSiteLink, true);
  }, []);

  return null;
}
