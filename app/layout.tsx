import type { ReactNode } from "react";
import "./globals.css";

export const metadata = { title: "Launchgate", description: "What stands between you and a live OAuth app" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <footer className="foot">
          <a href="/audit">Audit</a> · <a href="https://github.com/palakramchandani/launchgate" target="_blank" rel="noreferrer">Source code on GitHub ↗</a>
        </footer>
      </body>
    </html>
  );
}
