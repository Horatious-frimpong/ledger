import { Link } from "react-router-dom";
import { usePageTitle } from "../lib/usePageTitle";

export default function NotFound() {
  usePageTitle("Missing");
  return (
    <div className="container page">
      <div className="empty">
        <h1>Missing</h1>
        <Link to="/" className="btn btn--primary">Organizations</Link>
      </div>
    </div>
  );
}
