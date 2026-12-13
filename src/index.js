// ActionsTrue26 — Worker หลัก: รับเฉพาะ /api/* ที่เหลือเป็นไฟล์หน้าเว็บใน public/
import * as gd from './goodness.js';
import * as gt from './gate.js';
import * as st from './stats.js';
import { HttpError, json, scrub } from './util.js';
import { run, getMeta } from './db.js';
import * as auth from './auth.js';
import * as admin from './admin.js';
import * as att from './attendance.js';
import * as sc from './school.js';
import * as sf from './staffing.js';
import * as score from './score.js';
import * as rq from './requests.js';
import * as club from './clubs.js';
import * as reg from './registrar.js';
import * as duty from './duty.js';
import * as waste from './waste.js';
import * as site from './site.js';
import * as chat from './chat.js';
import * as salary from './salary.js';

const routes = [
  // สาธารณะ
  ['GET', '/api/setup/status', (c) => admin.setupStatus(c.env)],
  ['POST', '/api/setup/claim', (c) => admin.setupClaim(c.env, c.req)],
  ['POST', '/api/auth/login', (c) => auth.loginPassword(c.env, c.req)],
  ['POST', '/api/auth/logout', (c) => auth.logout(c.env, c.req)],
  ['GET', '/api/auth/invite-info', (c) => auth.inviteInfo(c.env, c.url)],
  ['POST', '/api/auth/accept-invite', (c) => auth.acceptInvite(c.env, c.req)],
  ['GET', '/api/auth/google/start', (c) => auth.googleStart(c.env, c.req)],
  ['GET', '/api/auth/google/callback', (c) => auth.googleCallback(c.env, c.req)],
  ['GET', '/api/settings', (c) => admin.getSettings(c.env, c.user).then((s) => json(s))],
  // ผู้ใช้ที่เข้าระบบแล้ว
  ['GET', '/api/me', (c) => att.me(c.env, c.user)],
  ['GET', '/api/classrooms', (c) => att.classrooms(c.env, c.user)],
  ['GET', '/api/attendance/sheet', (c) => att.sheet(c.env, c.url, c.user)],
  ['POST', '/api/attendance/ops', (c) => att.submitOps(c.env, c.req, c.user)],
  ['GET', '/api/attendance/week', (c) => att.myWeek(c.env, c.url, c.user)],
  ['GET', '/api/reports/daily', (c) => att.dailyReport(c.env, c.url, c.user)],
  ['POST', '/api/auth/password', (c) => auth.changePassword(c.env, c.req, c.user)],
  // ระบบรวม (v0.2)
  ['GET', '/api/home', (c) => sc.home(c.env, c.user)],
  ['GET', /^\/api\/students\/(\d+)\/summary$/, (c, m) => sc.studentSummary(c.env, c.user, Number(m[1]))],
  ['GET', /^\/api\/students\/(\d+)\/detail$/, (c, m) => st.studentDetail(c.env, c.user, Number(m[1]))],
  ['POST', /^\/api\/students\/(\d+)\/notes$/, (c, m) => st.addNote(c.env, c.req, c.user, Number(m[1]))],
  ['DELETE', /^\/api\/notes\/(\d+)$/, (c, m) => st.delNote(c.env, c.user, Number(m[1]))],
  ['POST', /^\/api\/students\/(\d+)\/guardian-invite$/, (c, m) => sc.guardianInvite(c.env, c.req, c.user, Number(m[1]))],
  ['GET', '/api/roster', (c) => sc.classroomRoster(c.env, c.url, c.user)],
  ['POST', '/api/student-logins', (c) => sc.createStudentLogins(c.env, c.req, c.user)],
  ['GET', '/api/timetable', (c) => sc.timetable(c.env, c.url, c.user)],
  ['POST', '/api/admin/import/timetable', (c) => sc.importTimetable(c.env, c.req, c.user)],
  ['GET', '/api/good/items', (c) => sc.goodItems(c.env, c.user)],
  ['GET', '/api/good/board', (c) => gd.board(c.env, c.url, c.user)],
  ['GET', '/api/good/history', (c) => gd.history(c.env, c.url, c.user)],
  ['GET', '/api/good/frequent', (c) => gd.frequent(c.env, c.user)],
  ['PUT', '/api/admin/good-items', (c) => sc.putGoodItems(c.env, c.req, c.user)],
  ['POST', '/api/good/give', (c) => sc.giveGood(c.env, c.req, c.user)],
  ['POST', /^\/api\/good\/(\d+)\/void$/, (c, m) => sc.voidGood(c.env, c.user, Number(m[1]))],
  ['GET', '/api/good/pending', (c) => sc.pendingGood(c.env, c.user)],
  ['POST', '/api/good/review', (c) => sc.reviewGood(c.env, c.req, c.user)],
  ['GET', '/api/gate/lookup', (c) => sc.gateLookup(c.env, c.url, c.user)],
  ['POST', '/api/gate/mark', (c) => sc.gateMark(c.env, c.req, c.user)],
  ['POST', /^\/api\/gate\/(\d+)\/undo$/, (c, m) => sc.gateUndo(c.env, c.user, Number(m[1]))],
  ['GET', '/api/gate/today', (c) => sc.gateToday(c.env, c.url, c.user)],
  ['GET', '/api/gate/init', (c) => gt.init(c.env, c.user)],
  ['GET', '/api/gate/day', (c) => gt.day(c.env, c.url, c.user)],
  ['POST', '/api/gate/save', (c) => gt.save(c.env, c.req, c.user)],
  ['GET', '/api/gate/summary', (c) => gt.summary(c.env, c.url, c.user)],
  ['GET', '/api/stats/overview', (c) => st.overview(c.env, c.url, c.user)],
  ['GET', '/api/stats/students', (c) => st.students(c.env, c.url, c.user)],
  ['GET', '/api/stats/range', (c) => st.rangeStats(c.env, c.url, c.user)],
  ['GET', '/api/stats/week', (c) => st.week(c.env, c.url, c.user)],
  ['GET', '/api/stats/teachers', (c) => st.teachers(c.env, c.url, c.user)],
  ['GET', '/api/stats/ms', (c) => st.msReport(c.env, c.url, c.user)],
  ['GET', '/api/stats/mine', (c) => st.mine(c.env, c.url, c.user)],
  // ไปราชการ/ลา + สอนแทน (v0.4.0)
  ['GET', '/api/leaves/mine', (c) => sf.myLeaves(c.env, c.user)],
  ['POST', '/api/leaves', (c) => sf.submitLeave(c.env, c.req, c.user)],
  ['PUT', /^\/api\/leaves\/(\d+)$/, (c, m) => sf.updateLeave(c.env, c.req, c.user, Number(m[1]))],
  ['POST', /^\/api\/leaves\/(\d+)\/cancel$/, (c, m) => sf.cancelLeave(c.env, c.user, Number(m[1]))],
  ['GET', '/api/leaves/review', (c) => sf.reviewList(c.env, c.url, c.user)],
  ['POST', /^\/api\/leaves\/(\d+)\/review$/, (c, m) => sf.reviewLeave(c.env, c.req, c.user, Number(m[1]))],
  ['GET', '/api/subs/setup', (c) => sf.subSetup(c.env, c.url, c.user)],
  ['POST', '/api/subs', (c) => sf.assign(c.env, c.req, c.user)],
  ['DELETE', /^\/api\/subs\/(\d+)$/, (c, m) => sf.cancelSub(c.env, c.user, Number(m[1]))],
  ['GET', '/api/subs/board', (c) => sf.board(c.env, c.url, c.user)],
  ['GET', '/api/subs/mine', (c) => sf.mine(c.env, c.user)],
  ['POST', '/api/subs/seen', (c) => sf.seen(c.env, c.req, c.user)],
  ['GET', '/api/subs/stats', (c) => sf.stats(c.env, c.url, c.user)],
  // งานทะเบียน (v0.4.3)
  ['GET', '/api/reg/students', (c) => reg.students(c.env, c.url, c.user)],
  ['POST', /^\/api\/reg\/students\/(\d+)\/status$/, (c, m) => reg.setStatus(c.env, c.req, c.user, Number(m[1]))],
  // ชุมนุม (v0.4.2)
  // เว็บไซต์โรงเรียน (v0.4.5) — /api/public/* ไม่ต้องเข้าระบบ
  ['GET', '/api/public/site', (c) => site.publicSite(c.env)],
  ['GET', '/api/public/posts', (c) => site.publicPosts(c.env, c.url)],
  ['GET', /^\/api\/public\/posts\/(\d+)$/, (c, m) => site.publicPost(c.env, Number(m[1]))],
  ['GET', /^\/api\/public\/img\/(\d+)$/, (c, m) => site.image(c.env, c.req, c.user, Number(m[1]))],
  ['GET', '/api/site/posts', (c) => site.adminList(c.env, c.url, c.user)],
  ['GET', /^\/api\/site\/posts\/(\d+)$/, (c, m) => site.adminGet(c.env, c.user, Number(m[1]))],
  ['POST', '/api/site/posts', (c) => site.save(c.env, c.req, c.user)],
  ['DELETE', /^\/api\/site\/posts\/(\d+)$/, (c, m) => site.remove(c.env, c.req, c.user, Number(m[1]))],
  ['POST', '/api/site/images', (c) => site.upload(c.env, c.req, c.user)],
  ['PUT', '/api/site/settings', (c) => site.putSite(c.env, c.req, c.user)],
  // สลิปเงินเดือน (v0.4.7)
  ['GET', '/api/salary/my', (c) => salary.mine(c.env, c.user)],
  ['GET', '/api/salary/my/year', (c) => salary.myYear(c.env, c.url, c.user)],
  ['GET', /^\/api\/salary\/my\/(\d+)$/, (c, m) => salary.mySlip(c.env, c.user, Number(m[1]))],
  ['GET', '/api/salary/batches', (c) => salary.batches(c.env, c.user)],
  ['POST', '/api/salary/import', (c) => salary.importBatch(c.env, c.req, c.user)],
  ['GET', /^\/api\/salary\/batches\/(\d+)$/, (c, m) => salary.batch(c.env, c.user, Number(m[1]))],
  ['DELETE', /^\/api\/salary\/batches\/(\d+)$/, (c, m) => salary.removeBatch(c.env, c.user, Number(m[1]))],
  ['POST', /^\/api\/salary\/batches\/(\d+)\/publish$/, (c, m) => salary.publish(c.env, c.req, c.user, Number(m[1]))],
  ['GET', /^\/api\/salary\/slips\/(\d+)$/, (c, m) => salary.slipAdmin(c.env, c.user, Number(m[1]))],
  // แชท (v0.4.6)
  ['GET', '/api/chat/rooms', (c) => chat.rooms(c.env, c.user)],
  ['GET', '/api/chat/unread', (c) => chat.unread(c.env, c.user)],
  ['GET', '/api/chat/contacts', (c) => chat.contacts(c.env, c.url, c.user)],
  ['POST', '/api/chat/dm', (c) => chat.openDm(c.env, c.req, c.user)],
  ['POST', '/api/chat/groups', (c) => chat.createGroup(c.env, c.req, c.user)],
  ['GET', '/api/chat/class', (c) => chat.classOptions(c.env, c.user)],
  ['POST', '/api/chat/class', (c) => chat.syncClass(c.env, c.req, c.user)],
  ['GET', /^\/api\/chat\/rooms\/(\d+)\/messages$/, (c, m) => chat.messages(c.env, c.url, c.user, Number(m[1]))],
  ['POST', /^\/api\/chat\/rooms\/(\d+)\/messages$/, (c, m) => chat.send(c.env, c.req, c.user, Number(m[1]))],
  ['POST', /^\/api\/chat\/rooms\/(\d+)\/read$/, (c, m) => chat.markRead(c.env, c.req, c.user, Number(m[1]))],
  ['PUT', /^\/api\/chat\/rooms\/(\d+)$/, (c, m) => chat.updateRoom(c.env, c.req, c.user, Number(m[1]))],
  ['DELETE', /^\/api\/chat\/messages\/(\d+)$/, (c, m) => chat.removeMessage(c.env, c.user, Number(m[1]))],
  ['POST', /^\/api\/chat\/messages\/(\d+)\/report$/, (c, m) => chat.report(c.env, c.req, c.user, Number(m[1]))],
  ['POST', '/api/chat/files', (c) => chat.uploadFile(c.env, c.req, c.user)],
  ['GET', /^\/api\/chat\/files\/(\d+)$/, (c, m) => chat.file(c.env, c.user, Number(m[1]))],
  ['GET', '/api/chat/reports', (c) => chat.reports(c.env, c.url, c.user)],
  ['POST', /^\/api\/chat\/reports\/(\d+)\/resolve$/, (c, m) => chat.resolveReport(c.env, c.req, c.user, Number(m[1]))],
  ['GET', '/api/heart', (c) => duty.summary(c.env, c.url, c.user)],
  ['GET', '/api/duty/day', (c) => duty.day(c.env, c.url, c.user)],
  ['POST', '/api/duty/check', (c) => duty.check(c.env, c.req, c.user)],
  ['GET', '/api/duty/setup', (c) => duty.setup(c.env, c.user)],
  ['PUT', '/api/duty/types', (c) => duty.putTypes(c.env, c.req, c.user)],
  ['PUT', '/api/duty/roster', (c) => duty.putRoster(c.env, c.req, c.user)],
  ['POST', '/api/duty/import', (c) => duty.importRoster(c.env, c.req, c.user)],
  ['GET', '/api/waste/types', (c) => waste.types(c.env, c.user)],
  ['PUT', '/api/waste/types', (c) => waste.putTypes(c.env, c.req, c.user)],
  ['GET', '/api/waste/lookup', (c) => waste.lookup(c.env, c.url, c.user)],
  ['POST', '/api/waste/deposit', (c) => waste.deposit(c.env, c.req, c.user)],
  ['POST', /^\/api\/waste\/(\d+)\/void$/, (c, m) => waste.voidDeposit(c.env, c.req, c.user, Number(m[1]))],
  ['GET', '/api/waste/donations', (c) => waste.donations(c.env, c.url, c.user)],
  ['POST', '/api/waste/donations', (c) => waste.donate(c.env, c.req, c.user)],
  ['POST', /^\/api\/waste\/donations\/(\d+)\/void$/, (c, m) => waste.voidDonation(c.env, c.req, c.user, Number(m[1]))],
  ['GET', '/api/waste/account', (c) => waste.account(c.env, c.url, c.user)],
  ['GET', '/api/waste/recent', (c) => waste.recent(c.env, c.url, c.user)],
  ['GET', '/api/waste/report', (c) => waste.report(c.env, c.url, c.user)],
  ['POST', '/api/waste/import', (c) => waste.importDeposits(c.env, c.req, c.user)],
  ['GET', '/api/clubs', (c) => club.list(c.env, c.url, c.user)],
  ['POST', '/api/clubs', (c) => club.save(c.env, c.req, c.user)],
  ['POST', '/api/clubs/import', (c) => club.importClubs(c.env, c.req, c.user)],
  ['POST', '/api/clubs/reg', (c) => club.setReg(c.env, c.req, c.user)],
  ['POST', '/api/clubs/join', (c) => club.join(c.env, c.req, c.user)],
  ['GET', '/api/clubs/report', (c) => club.report(c.env, c.user)],
  ['GET', /^\/api\/clubs\/(\d+)$/, (c, m) => club.detail(c.env, c.url, c.user, Number(m[1]))],
  ['DELETE', /^\/api\/clubs\/(\d+)$/, (c, m) => club.remove(c.env, c.user, Number(m[1]))],
  ['POST', /^\/api\/clubs\/(\d+)\/check$/, (c, m) => club.check(c.env, c.req, c.user, Number(m[1]))],
  ['DELETE', /^\/api\/clubs\/(\d+)\/sessions\/(\d+)$/, (c, m) => club.delSession(c.env, c.user, Number(m[1]), Number(m[2]))],
  ['POST', /^\/api\/clubs\/(\d+)\/results$/, (c, m) => club.results(c.env, c.req, c.user, Number(m[1]))],
  // คำร้องนักเรียน + การแจ้งเตือน (v0.4.1)
  ['GET', '/api/requests', (c) => rq.list(c.env, c.url, c.user)],
  ['POST', '/api/requests', (c) => rq.create(c.env, c.req, c.user)],
  ['POST', /^\/api\/requests\/(\d+)\/act$/, (c, m) => rq.act(c.env, c.req, c.user, Number(m[1]))],
  ['GET', '/api/noti', (c) => rq.notiList(c.env, c.url, c.user)],
  ['GET', '/api/noti/count', (c) => rq.notiCount(c.env, c.user)],
  ['POST', '/api/noti/read', (c) => rq.notiRead(c.env, c.req, c.user)],
  // คะแนนเก็บ / ปพ.5 (v0.4.0)
  ['GET', '/api/scores/courses', (c) => score.courses(c.env, c.url, c.user)],
  ['GET', '/api/scores/course', (c) => score.course(c.env, c.url, c.user)],
  ['PUT', '/api/scores', (c) => score.save(c.env, c.req, c.user)],
  ['PUT', '/api/scores/components', (c) => score.setComponents(c.env, c.req, c.user)],
  ['POST', '/api/scores/components/copy', (c) => score.copyComponents(c.env, c.req, c.user)],
  ['PUT', '/api/scores/override', (c) => score.setOverride(c.env, c.req, c.user)],
  ['POST', '/api/scores/status', (c) => score.setStatus(c.env, c.req, c.user)],
  ['GET', '/api/scores/sgs', (c) => score.sgsExport(c.env, c.url, c.user)],
  ['GET', '/api/scores/office', (c) => score.office(c.env, c.user)],
  ['GET', '/api/scores/student', (c) => score.studentScores(c.env, c.url, c.user)],
  ['GET', '/api/dashboard', (c) => sc.dashboard(c.env, c.url, c.user)],
  // ผู้ดูแล
  ['POST', '/api/setup/step', (c) => admin.setupStep(c.env, c.req, c.user)],
  ['PUT', '/api/admin/settings', (c) => admin.putSettings(c.env, c.req, c.user)],
  ['GET', '/api/admin/grades', (c) => admin.listGrades(c.env)],
  ['PUT', '/api/admin/grades', (c) => admin.putGrades(c.env, c.req, c.user)],
  ['GET', '/api/admin/terms', (c) => admin.listTerms(c.env)],
  ['PUT', '/api/admin/terms', (c) => admin.putTerm(c.env, c.req, c.user)],
  ['PUT', '/api/admin/classrooms', (c) => admin.putClassrooms(c.env, c.req, c.user)],
  ['POST', '/api/admin/import/students', (c) => admin.importStudents(c.env, c.req, c.user)],
  ['POST', '/api/admin/import/staff', (c) => admin.importStaff(c.env, c.req, c.user)],
  ['GET', '/api/admin/users', (c) => admin.listUsers(c.env, c.user)],
  ['POST', /^\/api\/admin\/users\/(\d+)\/invite$/, (c, m) => admin.reinvite(c.env, c.req, c.user, Number(m[1]))],
  ['PUT', /^\/api\/admin\/users\/(\d+)\/roles$/, (c, m) => admin.setUserRoles(c.env, c.req, c.user, Number(m[1]))],
  ['GET', '/api/admin/roles', (c) => admin.listRoles(c.env, c.user)],
  ['PUT', /^\/api\/admin\/users\/(\d+)\/status$/, (c, m) => admin.setUserStatus(c.env, c.req, c.user, Number(m[1]))],
  ['GET', '/api/admin/attendance-codes', (c) => admin.listAttendanceCodes(c.env, c.user)],
  ['PUT', '/api/admin/attendance-codes', (c) => admin.putAttendanceCodes(c.env, c.req, c.user)],
  ['GET', '/api/admin/health', (c) => admin.health(c.env, c.user)],
  ['POST', '/api/admin/report', (c) => admin.sendReport(c.env, c.req, c.user)],
];

// การเปลี่ยนแปลงข้อมูลทุกครั้งต้องมี header นี้ (กัน CSRF: ฟอร์มจากเว็บอื่นส่ง header นี้ไม่ได้)
const CSRF_HEADER = 'x-at26';

async function handle(req, env) {
  const url = new URL(req.url);
  if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);

  if (!['GET', 'HEAD'].includes(req.method) && req.headers.get(CSRF_HEADER) !== '1') {
    throw new HttpError(403, 'คำขอไม่ถูกต้อง');
  }

  // ถ้าโครงฐานข้อมูลยังไม่ถูกสร้าง (migration ยังไม่รัน) แจ้งชัด ๆ แทนการพัง
  try {
    await getMeta(env.DB, 'setup_step');
  } catch {
    throw new HttpError(503, 'ฐานข้อมูลยังไม่พร้อม: ระบบกำลังติดตั้งหรืออัปเดต ลองใหม่ใน 1-2 นาที');
  }

  for (const [method, path, fn] of routes) {
    if (method !== req.method) continue;
    const m = typeof path === 'string' ? (path === url.pathname ? [] : null) : url.pathname.match(path);
    if (!m) continue;
    const user = await auth.currentUser(env, req);
    return fn({ env, req, url, user }, m);
  }
  throw new HttpError(404, 'ไม่พบ API นี้');
}

export default {
  async fetch(req, env, ctx) {
    try {
      return await handle(req, env);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...(e.extra || {}) }, e.status);
      const route = new URL(req.url).pathname;
      console.error(route, e);
      ctx.waitUntil(
        run(env.DB, 'INSERT INTO error_log (route, message) VALUES (?, ?)', route, scrub(e && e.message)).catch(() => {}),
      );
      return json({ error: 'ระบบขัดข้อง ลองใหม่อีกครั้ง หากยังเป็นอยู่ให้แจ้งผู้ดูแล' }, 500);
    }
  },
};
