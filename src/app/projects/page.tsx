import Link from "next/link";
import { ProjectList } from "@/components/ProjectList";

export default function ProjectsPage() {
  return (
    <main className="projects-page">
      <div className="projects-scroll">
        <Link href="/" className="projects-back">
          ← Back to home
        </Link>
        <h1 className="projects-title">Projects</h1>
        <ProjectList />
      </div>
    </main>
  );
}
