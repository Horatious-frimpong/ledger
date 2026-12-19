import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { Loading } from "./components/States";
import Home from "./pages/Home";

// Everything except the home page loads on demand, so the first visit stays small.
const NewOrganization = lazy(() => import("./pages/NewOrganization"));
const Organization = lazy(() => import("./pages/Organization"));
const EditOrganization = lazy(() => import("./pages/EditOrganization"));
const EntryForm = lazy(() => import("./pages/EntryForm"));
const Assistant = lazy(() => import("./pages/Assistant"));
const All = lazy(() => import("./pages/All"));
const Report = lazy(() => import("./pages/Report"));
const NotFound = lazy(() => import("./pages/NotFound"));

export default function App() {
  return (
    <Suspense fallback={<div className="container"><Loading /></div>}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="all" element={<All />} />
          <Route path="new" element={<NewOrganization />} />
          <Route path="o/:orgId" element={<Organization />} />
          <Route path="o/:orgId/edit" element={<EditOrganization />} />
          <Route path="o/:orgId/add" element={<EntryForm />} />
          <Route path="o/:orgId/entries/:entryId" element={<EntryForm />} />
          <Route path="o/:orgId/report" element={<Report />} />
          <Route path="o/:orgId/assistant" element={<Assistant />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
