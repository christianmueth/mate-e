import { redirect } from "next/navigation";

/** The list of briefings lives on the Capture tab. */
export default function BriefingsIndex() {
  redirect("/capture");
}
