import React, { lazy, Suspense, useCallback, useState } from 'react';
import type { AdminSessionUser } from '../core/auth/LocalAccountAuthService';
import type { UserRole } from '../core/types/schema';

const StudentGFormSimulatorModal = lazy(() =>
  import('./StudentGFormSimulatorModal').then((m) => ({ default: m.StudentGFormSimulatorModal }))
);
const GoogleDocsPreviewModal = lazy(() =>
  import('./GoogleDocsPreviewModal').then((m) => ({ default: m.GoogleDocsPreviewModal }))
);
const GasScriptModal = lazy(() =>
  import('./GasScriptModal').then((m) => ({ default: m.GasScriptModal }))
);
const SpreadsheetConfigModal = lazy(() =>
  import('./SpreadsheetConfigModal').then((m) => ({ default: m.SpreadsheetConfigModal }))
);
const AutoGenerateSyncModal = lazy(() =>
  import('./AutoGenerateSyncModal').then((m) => ({ default: m.AutoGenerateSyncModal }))
);
const SetupWizardModal = lazy(() =>
  import('./SetupWizardModal').then((m) => ({ default: m.SetupWizardModal }))
);
const LoginModal = lazy(() =>
  import('./LoginModal').then((m) => ({ default: m.LoginModal }))
);
const StudentApplicationWizard = lazy(() =>
  import('./StudentApplicationWizard').then((m) => ({ default: m.StudentApplicationWizard }))
);
const TeacherMonitoringPortal = lazy(() =>
  import('./TeacherMonitoringPortal').then((m) => ({ default: m.TeacherMonitoringPortal }))
);
const GoogleDocsTemplateManagerModal = lazy(() =>
  import('./GoogleDocsTemplateManagerModal').then((m) => ({
    default: m.GoogleDocsTemplateManagerModal,
  }))
);
const AccountManagementModal = lazy(() =>
  import('./AccountManagementModal').then((m) => ({ default: m.AccountManagementModal }))
);

export type GlobalOverlayModal =
  | 'login'
  | 'student_wizard'
  | 'teacher_monitoring'
  | 'template_manager'
  | 'wizard'
  | 'simulator'
  | 'gas'
  | 'sheet_config'
  | 'auto_generate'
  | 'account'
  | null;

export interface DocsPreviewPayload {
  isOpen: boolean;
  selectedStudent: any;
  selectedStudents: any[];
  allStudents: any[];
  sourceModuleId?: string;
}

export function useGlobalModals(initialPortal: 'monitoring' | 'pengajuan' | null) {
  const [activeOverlay, setActiveOverlay] = useState<GlobalOverlayModal>(() => {
    if (initialPortal === 'pengajuan') return 'student_wizard';
    if (initialPortal === 'monitoring') return 'teacher_monitoring';
    return null;
  });

  const [docsPreview, setDocsPreview] = useState<DocsPreviewPayload>({
    isOpen: false,
    selectedStudent: null,
    selectedStudents: [],
    allStudents: [],
    sourceModuleId: undefined,
  });

  const openModal = useCallback((modal: GlobalOverlayModal) => {
    setActiveOverlay(modal);
  }, []);

  const closeOverlay = useCallback(() => {
    setActiveOverlay(null);
  }, []);

  const openDocsForStudent = useCallback(
    (
      studentData: any,
      selectedList: any[] = [],
      allList: any[] = [],
      sourceModuleId?: string
    ) => {
      setDocsPreview({
        isOpen: true,
        selectedStudent: studentData,
        selectedStudents: selectedList,
        allStudents: allList,
        sourceModuleId,
      });
    },
    []
  );

  const closeDocsPreview = useCallback(() => {
    setDocsPreview((prev) => ({ ...prev, isOpen: false }));
  }, []);

  const activePortal: 'monitoring' | 'pengajuan' | null =
    activeOverlay === 'teacher_monitoring'
      ? 'monitoring'
      : activeOverlay === 'student_wizard'
      ? 'pengajuan'
      : null;

  return {
    activeOverlay,
    activePortal,
    docsPreview,
    openModal,
    closeOverlay,
    openDocsForStudent,
    closeDocsPreview,
  };
}

interface GlobalModalHostProps {
  activeOverlay: GlobalOverlayModal;
  docsPreview: DocsPreviewPayload;
  userRole: UserRole;
  currentUser: AdminSessionUser | null;
  onCloseOverlay: () => void;
  onCloseDocsPreview: () => void;
  onOpenDocsForStudent: (
    studentData: any,
    selectedList?: any[],
    allList?: any[],
    sourceModuleId?: string
  ) => void;
  onLoginSuccess: (user: AdminSessionUser) => void;
  onRefreshData: () => void;
  onConfigUpdated: () => void;
  onNavigatePengajuan: () => void;
  onCurrentUserUpdated: (user: AdminSessionUser) => void;
}

export const GlobalModalHost: React.FC<GlobalModalHostProps> = ({
  activeOverlay,
  docsPreview,
  userRole,
  currentUser,
  onCloseOverlay,
  onCloseDocsPreview,
  onOpenDocsForStudent,
  onLoginSuccess,
  onRefreshData,
  onConfigUpdated,
  onNavigatePengajuan,
  onCurrentUserUpdated,
}) => {
  const isSuperAdmin = userRole === 'SuperAdmin';

  return (
    <Suspense fallback={null}>
      {activeOverlay === 'login' && (
        <LoginModal isOpen={true} onClose={onCloseOverlay} onLoginSuccess={onLoginSuccess} />
      )}

      {activeOverlay === 'student_wizard' && (
        <StudentApplicationWizard
          isOpen={true}
          onClose={onCloseOverlay}
          onSuccessOpenDocs={(submitted) => {
            onOpenDocsForStudent(submitted, [], [], 'pengajuan');
          }}
        />
      )}

      {activeOverlay === 'teacher_monitoring' && (
        <TeacherMonitoringPortal
          isOpen={true}
          onClose={onCloseOverlay}
          onSuccess={onRefreshData}
        />
      )}

      {activeOverlay === 'template_manager' && isSuperAdmin && (
        <GoogleDocsTemplateManagerModal
          isOpen={true}
          onClose={onCloseOverlay}
          onUpdated={onRefreshData}
        />
      )}

      {activeOverlay === 'wizard' && isSuperAdmin && (
        <SetupWizardModal
          isOpen={true}
          onClose={onCloseOverlay}
          onConfigured={onConfigUpdated}
        />
      )}

      {activeOverlay === 'simulator' && isSuperAdmin && (
        <StudentGFormSimulatorModal
          isOpen={true}
          onClose={onCloseOverlay}
          onFormSubmitted={onNavigatePengajuan}
        />
      )}

      {docsPreview.isOpen && (
        <GoogleDocsPreviewModal
          isOpen={true}
          onClose={onCloseDocsPreview}
          selectedStudent={docsPreview.selectedStudent}
          selectedStudents={docsPreview.selectedStudents}
          allStudents={docsPreview.allStudents}
          sourceModuleId={docsPreview.sourceModuleId}
        />
      )}

      {activeOverlay === 'gas' && isSuperAdmin && (
        <GasScriptModal isOpen={true} onClose={onCloseOverlay} />
      )}

      {activeOverlay === 'sheet_config' && isSuperAdmin && (
        <SpreadsheetConfigModal
          isOpen={true}
          onClose={onCloseOverlay}
          onConfigUpdated={onConfigUpdated}
        />
      )}

      {activeOverlay === 'auto_generate' && isSuperAdmin && (
        <AutoGenerateSyncModal
          isOpen={true}
          onClose={onCloseOverlay}
          onSuccess={onConfigUpdated}
        />
      )}

      {activeOverlay === 'account' && isSuperAdmin && (
        <AccountManagementModal
          isOpen={true}
          onClose={onCloseOverlay}
          currentUser={currentUser}
          onCurrentUserUpdated={onCurrentUserUpdated}
        />
      )}
    </Suspense>
  );
};
