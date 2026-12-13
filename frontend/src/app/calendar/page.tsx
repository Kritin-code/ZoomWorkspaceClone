import { Suspense } from "react";
import Workplace from "@/components/Workplace";

export default function CalendarPage() {
  return <Suspense><Workplace page="calendar"/></Suspense>;
}
