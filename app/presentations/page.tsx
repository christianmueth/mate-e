import { redirect } from "next/navigation";

/** The list of presentations lives on the Capture tab. */
export default function PresentationsIndex() {
  redirect("/capture?make=presentation");
}
