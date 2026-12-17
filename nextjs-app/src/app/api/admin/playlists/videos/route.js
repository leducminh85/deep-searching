// Same handler as /api/data. It lives under /api/admin so the session middleware lets an
// admin-only browser through; the handler itself requires the admin cookie for ?playlist=.
export { GET } from '../../../data/route';
