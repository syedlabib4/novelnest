import type { AnchorHTMLAttributes } from "react";
// Document navigation lets the service worker restore every static route even
// when a Next.js RSC payload has never been requested on this device.
export default function Link(props: AnchorHTMLAttributes<HTMLAnchorElement>) { return <a {...props} />; }
