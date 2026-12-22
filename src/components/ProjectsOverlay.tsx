"use client";

import type { View } from "@/app/page";
import { ProjectList } from "@/components/ProjectList";

export function ProjectsOverlay({
  view,
  onViewChange,
}: {
  view: View;
  onViewChange: (v: View) => void;
}) {
  const open = view === "projects";

  return (
    <div
      className={`fixed inset-0 z-20 ${
        open ? "pointer-events-auto" : "pointer-events-none"
      }`}
      inert={!open}
    >
      <aside
        className={`projects-panel ${open ? "is-open" : ""}`}
        role="dialog"
        aria-label="Projects"
      >
        <button
          className="panel-close"
          onClick={() => onViewChange("home")}
          aria-label="Close projects"
        >
          ✕
        </button>
        <div className="projects-scroll">
          <h1 className="projects-title">Projects</h1>
          <ProjectList />
        </div>
      </aside>
    </div>
  );
}
