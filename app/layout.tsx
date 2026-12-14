import type { ReactNode } from "react";
import "./globals.css";

export const metadata = { title: "Launchgate", description: "What stands between you and a live OAuth app" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-white text-neutral-900">{children}</body>
    </html>
  );
}
