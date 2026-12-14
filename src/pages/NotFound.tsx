import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";

export function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-20 text-center">
      <p className="text-lg font-medium">That page does not exist.</p>
      <Button asChild variant="outline">
        <Link to="/">Back to the overview</Link>
      </Button>
    </div>
  );
}
