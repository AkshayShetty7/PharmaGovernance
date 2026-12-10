import { Routes, Route, Navigate } from "react-router-dom";
import "./App.css";
import Layout from "./components/Layout";
import { DialogHost } from "./components/ConfirmDialog";
import Dashboard from "./pages/Dashboard";
import ChangeRequests from "./pages/ChangeRequests";
import NewChangeRequest from "./pages/NewChangeRequest";
import Products from "./pages/Products";
import PlmInbox from "./pages/PlmInbox";
import DocumentsOverview from "./pages/DocumentsOverview";
import ProductDetail from "./pages/ProductDetail";
import Reports from "./pages/Reports";
import Settings from "./pages/Settings";
import ProductKnowledge from "./pages/change-request/ProductKnowledge";
import AIImpact from "./pages/change-request/AIImpact";
import RegulatoryImpact from "./pages/change-request/RegulatoryImpact";
import CountryPlan from "./pages/change-request/CountryPlan";
import GeneratedDocuments from "./pages/change-request/GeneratedDocuments";
import ComplianceGaps from "./pages/change-request/ComplianceGaps";
import Recommendations from "./pages/change-request/Recommendations";
import WorkflowApprovals from "./pages/change-request/WorkflowApprovals";
import FinalReport from "./pages/change-request/FinalReport";
import ChangeChat from "./pages/change-request/ChangeChat";
import ComplianceValidate from "./pages/compliance/ComplianceValidate";
import ComplianceRecords from "./pages/compliance/ComplianceRecords";
import ComplianceReport from "./pages/compliance/ComplianceReport";
import CertificationDetail from "./pages/certifications/CertificationDetail";
import RenewalReassessment from "./pages/certifications/RenewalReassessment";
import KnowledgeBase from "./pages/knowledge/KnowledgeBase";
import Assistant from "./pages/knowledge/Assistant";
import RegulatorQueries from "./pages/regulator-queries/RegulatorQueries";
import RegulatorQueryRecords from "./pages/regulator-queries/RegulatorQueryRecords";
import RegulatorQueryDetail from "./pages/regulator-queries/RegulatorQueryDetail";
import Login from "./pages/Login";
import { useCurrentUser } from "./auth";
 
function App() {
  const user = useCurrentUser();
  if (!user) return <Login />;
  return (
    <>
    <DialogHost />
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/dashboard" element={<Navigate to="/" replace />} />
        <Route path="/certifications" element={<Navigate to="/reports?tab=certifications" replace />} />
        <Route path="/certifications/:id" element={<CertificationDetail />} />
        <Route path="/certifications/:id/reassessment" element={<RenewalReassessment />} />
        <Route path="/compliance" element={<ComplianceValidate />} />
        <Route path="/compliance/reports" element={<Navigate to="/compliance/records?view=all" replace />} />
        <Route path="/compliance/records" element={<ComplianceRecords />} />
        <Route path="/compliance/validations/:id" element={<ComplianceReport />} />
        <Route path="/change-requests" element={<ChangeRequests />} />
        <Route path="/change-requests/new" element={<NewChangeRequest />} />
        <Route path="/change-requests/:id" element={<ChangeChat />} />
        <Route path="/change-requests/:id/product-knowledge" element={<ProductKnowledge />} />
        <Route path="/change-requests/:id/ai-impact" element={<AIImpact />} />
        <Route path="/change-requests/:id/regulatory-impact" element={<RegulatoryImpact />} />
        <Route path="/change-requests/:id/countries" element={<CountryPlan />} />
        <Route path="/change-requests/:id/generated-documents" element={<GeneratedDocuments />} />
        <Route path="/change-requests/:id/compliance-gaps" element={<ComplianceGaps />} />
        <Route path="/change-requests/:id/recommendations" element={<Recommendations />} />
        <Route path="/change-requests/:id/workflow" element={<WorkflowApprovals />} />
        <Route path="/change-requests/:id/report" element={<FinalReport />} />
        <Route path="/plm-inbox" element={<PlmInbox />} />
        <Route path="/documents" element={<DocumentsOverview />} />
        <Route path="/knowledge" element={<KnowledgeBase />} />
        <Route path="/assistant" element={<Assistant />} />
        <Route path="/regulator-queries" element={<RegulatorQueries />} />
        <Route path="/regulator-queries/records" element={<RegulatorQueryRecords />} />
        <Route path="/regulator-queries/:id" element={<RegulatorQueryDetail />} />
        <Route path="/products" element={<Products />} />
        <Route path="/products/:id" element={<ProductDetail />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
    </>
  );
}
 
export default App;