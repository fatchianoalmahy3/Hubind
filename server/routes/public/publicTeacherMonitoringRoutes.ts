import type { Express } from 'express';
import { registerTeacherQueryRoutes } from './teacherQueryRoutes';
import { registerTeacherSubmissionRoutes } from './teacherSubmissionRoutes';

export function registerPublicTeacherMonitoringRoutes(app: Express): void {
  registerTeacherQueryRoutes(app);
  registerTeacherSubmissionRoutes(app);
}
