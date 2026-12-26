const request = require('supertest');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
jest.mock('ioredis');
jest.mock('bull');

const app = require('../../server');
const dbHandler = require('../setup/db');
const User = require('../../models/User');
const Course = require('../../models/Course');
const TermExamMarks = require('../../models/TermExamMarks');
const MarkChangeLog = require('../../models/MarkChangeLog');
const ocrJobStore = require('../../utils/ocrJobStore');

const token = (user) => `Bearer ${jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '1d' })}`;
const createUser = (name, role, extra = {}) => User.create({
    name, role, email: `${name.toLowerCase().replace(' ', '.')}@university.edu`, password: 'securepassword',
    isEmailVerified: true, isApprovedByAdmin: true, isActive: true, ...extra
});

beforeAll(async () => await dbHandler.connect());
afterEach(async () => {
    jest.restoreAllMocks();
    await dbHandler.clearDatabase();
});
afterAll(async () => await dbHandler.closeDatabase());

describe('Term exam mark change log', () => {
    let teacher, otherTeacher, admin, student, course;

    const save = (marks, extra = {}, user = teacher) => request(app).post('/api/term-exam-marks')
        .set('Authorization', token(user))
        .send({ studentId: student._id, courseId: course._id, section: 'A', marks, ...extra });
    const getHistory = (user, section = 'A') => request(app)
        .get(`/api/term-exam-marks/${student._id}/${course._id}/history?section=${section}`)
        .set('Authorization', token(user));
    const savedMarks = async () => (await TermExamMarks.findOne({ student: student._id }).lean())?.marks;

    const mockOcrJob = (marks, extra = {}) => {
        const job = {
            jobId: uuidv4(), status: 'completed', marks, review: null, section: 'A',
            userId: String(teacher._id), studentId: String(student._id), courseId: String(course._id), ...extra
        };
        jest.spyOn(ocrJobStore, 'getJob').mockImplementation(async (id) => (id === job.jobId ? job : null));
        return job.jobId;
    };

    beforeEach(async () => {
        teacher = await createUser('Test Teacher', 'teacher');
        otherTeacher = await createUser('Other Teacher', 'teacher');
        admin = await createUser('Test Admin', 'admin');
        student = await createUser('Test Student', 'student', { roll: '2101000' });
        course = await Course.create({
            courseCode: 'CSE-101', courseTitle: 'Intro to Computer Science', credit: 3,
            course_type: 'THEORY', course_offered_to: 'CSE', category: 'COMPULSORY', createdBy: teacher._id,
            course_objectives: ['Obj 1'], kpa_mapping: ['K1'],
            course_content: [{ concept_description: 'Concepts' }], lecture_plan: [{ plan: 'Plan 1' }],
            assignedTeachers: [{ teacher: teacher._id, section: 'A' }, { teacher: otherTeacher._id, section: 'B' }],
            assignedBatches: [{ batch: '21', deptCode: 'CSE' }], yearLevel: 1, semester: 1
        });
    });

    it('records the OCR reading, the correction, the user and the time', async () => {
        // OCR reads Q1a right, misreads Q2a, and finds a mark in the blank cell Q3a
        const ocrJobId = mockOcrJob({ a: { '1': '5', '2': '7', '3': '1', '4': '' } }, { review: { a: ['2'] } });
        const before = Date.now();
        expect((await save({ a: { '1': '5.0', '2': '1', '3': '', '4': '' } }, { ocrJobId })).status).toBe(200);

        const { status, body } = await getHistory(teacher);
        expect(status).toBe(200);
        expect(body.count).toBe(1);
        expect(body.data[0]).toMatchObject({
            action: 'save', ocrJobId, ocrReadingFound: true,
            changedBy: String(teacher._id), changedByName: 'Test Teacher', changedByEmail: teacher.email,
            changes: [
                { question: '1', part: 'a', ocrValue: '5', previousValue: '', newValue: '5.0', flagged: false },
                { question: '2', part: 'a', ocrValue: '7', previousValue: '', newValue: '1', flagged: true },
                { question: '3', part: 'a', ocrValue: '1', previousValue: '', newValue: '', flagged: false }
            ]
        });
        expect(new Date(body.data[0].createdAt).getTime()).toBeGreaterThanOrEqual(before);
    });

    it('adds an entry per save, newest first, and leaves earlier entries unchanged', async () => {
        const ocrJobId = mockOcrJob({ a: { '1': '7' } });
        await save({ a: { '1': '1' } }, { ocrJobId });
        const first = (await getHistory(teacher)).body.data[0];

        await save({ a: { '1': '1', '2': '4' } }, { ocrJobId }); // the Q1a correction is not listed again
        await save({ a: { '1': '2', '2': '4' } }, {}, admin);
        await save({ a: { '1': '2', '2': '4' } }); // nothing changed, but the save is still on record

        const { data } = (await getHistory(teacher)).body;
        expect(data.map(e => [e.changedByName, e.changes.map(c => `${c.question}${c.part}:${c.previousValue}>${c.newValue}`)])).toEqual([
            ['Test Teacher', []],
            ['Test Admin', ['1a:1>2']],
            ['Test Teacher', ['2a:>4']],
            ['Test Teacher', ['1a:>1']]
        ]);
        expect(data[3]).toEqual(first);
    });

    it('still accepts requests from clients that do not send an OCR job', async () => {
        const res = await save({ a: { '1': '3' } });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ success: true, message: 'Marks saved successfully', data: { totalMarks: 3, section: 'A' } });

        const { data } = (await getHistory(teacher)).body;
        expect(data[0]).toMatchObject({ ocrJobId: null, ocrReadingFound: false, changes: [{ ocrValue: null, newValue: '3' }] });
    });

    it('updates marks saved before the log existed and records their previous values', async () => {
        await TermExamMarks.collection.insertOne({
            student: student._id, course: course._id, section: 'A', marks: { a: { '1': '8' } }, totalMarks: 8
        });
        expect((await getHistory(teacher)).body).toMatchObject({ success: true, count: 0, data: [] });

        expect((await save({ a: { '1': '9' } })).status).toBe(200);
        expect(await TermExamMarks.countDocuments()).toBe(1);
        expect((await savedMarks()).a['1']).toBe('9');
        expect((await getHistory(teacher)).body.data[0].changes).toMatchObject([{ previousValue: '8', newValue: '9' }]);
    });

    it('saves the marks when the OCR reading is expired, unusable or Redis does not answer', async () => {
        jest.spyOn(console, 'error').mockImplementation(() => {});
        const attempt = async (value, ocrJobId) => {
            expect((await save({ a: { '1': value } }, { ocrJobId })).status).toBe(200);
            return (await getHistory(teacher)).body.data[0];
        };

        const mismatched = mockOcrJob({ a: { '1': '9' } }, { studentId: String(otherTeacher._id) });
        expect(await attempt('1', mismatched)).toMatchObject({ ocrJobId: mismatched, ocrReadingFound: false, changes: [{ ocrValue: null }] });
        expect(await attempt('2', uuidv4())).toMatchObject({ ocrReadingFound: false, changes: [{ ocrValue: null }] });
        expect(await attempt('3', { $ne: null })).toMatchObject({ ocrJobId: null });

        jest.spyOn(ocrJobStore, 'getJob').mockRejectedValue(new Error('connection lost'));
        expect(await attempt('4', uuidv4())).toMatchObject({ ocrReadingFound: false });
        jest.spyOn(ocrJobStore, 'getJob').mockReturnValue(new Promise(() => {}));
        expect(await attempt('5', uuidv4())).toMatchObject({ ocrReadingFound: false });
    }, 15000);

    it('never changes marks without an entry, or keeps an entry for marks that were not saved', async () => {
        jest.spyOn(console, 'error').mockImplementation(() => {});
        await save({ a: { '1': '3' } });

        const create = jest.spyOn(MarkChangeLog, 'create').mockRejectedValue(new Error('log unavailable'));
        expect((await save({ a: { '1': '4' } })).status).toBe(500);
        expect((await savedMarks()).a['1']).toBe('3');
        create.mockRestore();

        const update = jest.spyOn(TermExamMarks, 'findOneAndUpdate').mockRejectedValue(new Error('write failed'));
        expect((await save({ a: { '1': '4' } })).status).toBe(500);
        update.mockRestore();
        expect(await MarkChangeLog.countDocuments()).toBe(1);
    });

    it('keeps previous values consistent when saves overlap', async () => {
        await save({ a: { '1': '0' } });
        const results = await Promise.all([save({ a: { '1': '1' } }), save({ a: { '1': '2' } }, {}, admin)]);
        expect(results.map(r => r.status)).toEqual([200, 200]);

        const chain = (await MarkChangeLog.find().lean()).map(e => e.changes[0]);
        const last = (await savedMarks()).a['1'];
        const middle = last === '1' ? '2' : '1';
        expect(chain).toEqual(expect.arrayContaining([
            expect.objectContaining({ previousValue: '0', newValue: middle }),
            expect.objectContaining({ previousValue: middle, newValue: last })
        ]));
    });

    it('keeps the history after the marks, the batch and the teacher account are deleted', async () => {
        const url = `/api/term-exam-marks/${student._id}/${course._id}?section=A`;
        const remove = () => request(app).delete(url).set('Authorization', token(teacher));
        await save({ a: { '1': '3' } });
        expect((await remove()).status).toBe(200);
        expect((await remove()).status).toBe(404); // nothing left to delete, so nothing is logged

        await save({ a: { '1': '6' } });
        const unassign = await request(app).delete(`/api/admin/courses/${course._id}/unassign-batch`)
            .set('Authorization', token(admin)).send({ batch: '21', deptCode: 'CSE' });
        expect(unassign.status).toBe(200);
        expect(await TermExamMarks.countDocuments()).toBe(0);
        await User.findByIdAndDelete(teacher._id);

        const { data } = (await getHistory(admin)).body;
        expect(data.map(e => [e.action, e.changedByName, e.changes[0].previousValue, e.changes[0].newValue])).toEqual([
            ['delete', 'Test Admin', '6', ''],
            ['save', 'Test Teacher', '', '6'],
            ['delete', 'Test Teacher', '3', ''],
            ['save', 'Test Teacher', '', '3']
        ]);
    });

    it('is visible only to admins and the teacher assigned to the section', async () => {
        await save({ a: { '1': '3' } });
        expect((await getHistory(student)).status).toBe(403);
        expect((await getHistory(otherTeacher)).status).toBe(403);
        expect((await getHistory(otherTeacher, 'B')).body.count).toBe(0);
        expect((await getHistory(admin)).body.count).toBe(1);
    });
});
