import { useSyncExternalStore } from "react";

const subscribeLocation = () => () => {};
const browserOrigin = () => window.location.origin;
const serverOrigin = () => "";

export function websiteOrigin(current: string, configured?: string) {
  if (configured) return configured;
  if (!current) return "";
  const url = new URL(current);
  if (["localhost", "127.0.0.1"].includes(url.hostname) && url.port === "3101") url.port = "3000";
  return url.origin;
}

export function useWebsiteOrigin() {
  const current = useSyncExternalStore(subscribeLocation, browserOrigin, serverOrigin);
  return websiteOrigin(current, process.env.NEXT_PUBLIC_WEBSITE_URL);
}
