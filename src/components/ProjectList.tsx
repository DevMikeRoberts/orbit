import { projects } from "@/data/projects";

/** The project cards, shared by the overlay and the /projects page. */
export function ProjectList() {
  return (
    <ul className="projects-grid">
      {projects.map((project) => {
        const content = (
          <>
            <h2 className="project-card-title">{project.title}</h2>
            <p className="project-card-blurb">{project.blurb}</p>
            <p className="project-card-tags">{project.tags.join(", ")}</p>
            {project.github && (
              <span className="project-card-link">
                View on GitHub <span aria-hidden="true">↗</span>
              </span>
            )}
          </>
        );

        return (
          <li key={project.title}>
            {project.github ? (
              <a
                href={project.github}
                target="_blank"
                rel="noopener noreferrer"
                className="project-card"
              >
                {content}
              </a>
            ) : (
              <div className="project-card">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
