"use client";

import type { View } from "@/app/page";

const links: { label: string; view?: View; href?: string }[] = [
  { label: "Resume", href: "/michael_roberts_resume.pdf" },
  { label: "Projects", view: "projects" },
  { label: "Contact", view: "contact" },
];

export function Header({
  view,
  onViewChange,
}: {
  view: View;
  onViewChange: (v: View) => void;
}) {
  return (
    <header className="fixed top-0 left-0 right-0 z-10 flex items-center justify-between px-3 py-3 sm:px-6">
      <button
        onClick={() => onViewChange("home")}
        className="text-sm font-semibold tracking-tight text-white/85 [text-shadow:0_1px_6px_rgb(0_0_0/0.8)] transition-colors hover:text-white"
      >
        @devmikeroberts
      </button>
      <nav className="flex items-center gap-1 rounded-full bg-[#090d17]/80 px-2 py-1 border border-white/10">
        {links.map((link) =>
          link.href ? (
            <a
              key={link.label}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full px-2 py-1.5 text-xs font-medium text-white/70 transition-colors hover:text-white hover:bg-white/10 sm:px-3"
            >
              {link.label}
            </a>
          ) : link.view ? (
            <button
              key={link.label}
              onClick={() => onViewChange(link.view!)}
              className={`rounded-full px-2 py-1.5 text-xs font-medium transition-colors sm:px-3 ${
                view === link.view
                  ? "text-white bg-white/15"
                  : "text-white/70 hover:text-white hover:bg-white/10"
              }`}
            >
              {link.label}
            </button>
          ) : (
            <span
              key={link.label}
              className="rounded-full px-2 py-1.5 text-xs font-medium text-white/30 cursor-default sm:px-3"
            >
              {link.label}
            </span>
          ),
        )}
      </nav>
    </header>
  );
}
