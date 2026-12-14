import type { ReactNode } from "react";
import "./globals.css";

export const metadata = { title: "Launchgate", description: "What stands between you and a live OAuth app" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <footer className="mx-auto max-w-[680px] px-4 pb-10 text-sm">
          <a className="src" href="https://github.com/palakramchandani/launchgate" target="_blank" rel="noreferrer">Source code on GitHub ↗</a>
        </footer>
      </body>
    </html>
  );
}
