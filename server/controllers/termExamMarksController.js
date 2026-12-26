const TermExamMarks = require('../models/TermExamMarks');
const Course = require('../models/Course');
const User = require('../models/User');
const TermExamAttainment = require('../models/TermExamAttainment');
const MarkChangeLog = require('../models/MarkChangeLog');
const { validateTermExamMarks } = require('../utils/termExamMarks');
const { saveMarksWithLog, logMarkDeletions } = require('../utils/markChangeLog');

exports.saveTermExamMarks = async (req, res) => {
  try {
    const { studentId, courseId, section, marks, imageUrl, ocrJobId } = req.body;

    if (!studentId || !courseId || !marks) {
      return res.status(400).json({
        success: false,
        message: 'Student ID, Course ID, and marks are required'
      });
    }

    if (imageUrl != null) {
      if (!String(imageUrl).startsWith('data:image/')) {
        return res.status(400).json({
          success: false,
          message: 'imageUrl must be a base64 data URI (data:image/...)'
        });
      }
      if (imageUrl.length > 20 * 1024 * 1024) {
        return res.status(400).json({
          success: false,
          message: 'Image data exceeds the 20 MB limit'
        });
      }
    }

    const course = await Course.findById(courseId);
    if (!course) {
      return res.status(404).json({
        success: false,
        message: 'Course not found'
      });
    }

    if (course.course_type === 'THEORY' && !section) {
      return res.status(400).json({
        success: false,
        message: 'Section (A or B) is required for theory courses'
      });
    }

    if (section && !['A', 'B'].includes(section)) {
      return res.status(400).json({
        success: false,
        message: 'Section must be A or B'
      });
    }

    const student = await User.findById(studentId);
    if (!student || student.role !== 'student') {
      return res.status(404).json({
        success: false,
        message: 'Student not found'
      });
    }

    if (req.user.role === 'teacher') {
      const isAssigned = course.assignedTeachers.some(assignment => {
        const teacherId = assignment.teacher?._id || assignment.teacher;
        const matches = teacherId.toString() === req.user._id.toString();
        if (section && matches) {
          return assignment.section === section;
        }
        return matches;
      });

      if (!isAssigned) {
        return res.status(403).json({
          success: false,
          message: 'Access denied. You are not assigned to this course.'
        });
      }
    }

    const allocationField = section === 'B' ? 'sectionBRows' : 'sectionARows';
    const allocation = section && await TermExamAttainment.findOne({ course: courseId })
      .select(allocationField).lean();
    const { error, totalMarks } = validateTermExamMarks(marks, section, allocation?.[allocationField]);
    if (error) return res.status(400).json({ success: false, message: error });

    const termExamMarks = await saveMarksWithLog({
      studentId,
      courseId,
      section,
      update: {
        marks,
        totalMarks,
        imageUrl: imageUrl || null,
        enteredBy: req.user._id,
        lastModified: Date.now()
      },
      user: req.user,
      ocrJobId
    });

    if (!termExamMarks) {
      return res.status(409).json({
        success: false,
        message: 'These marks are being saved by someone else. Please try again.'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Marks saved successfully',
      data: termExamMarks
    });

  } catch (error) {
    console.error('Save term exam marks error:', error);
    
    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: 'Marks already exist for this student and course'
      });
    }

    res.status(500).json({
      success: false,
      message: 'Server error saving marks'
    });
  }
};

exports.getTermExamMarks = async (req, res) => {
  try {
    const { studentId, courseId } = req.params;
    const { section } = req.query;

    if (req.user.role === 'student' && req.user._id.toString() !== studentId) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You can only view your own marks.'
      });
    }

    if (req.user.role === 'teacher') {
      const course = await Course.findById(courseId);
      if (!course) {
        return res.status(404).json({
          success: false,
          message: 'Course not found'
        });
      }

      const isAssigned = course.assignedTeachers.some(assignment => {
        const teacherId = assignment.teacher?._id || assignment.teacher;
        const matches = teacherId.toString() === req.user._id.toString();
        if (section && matches) {
          return assignment.section === section;
        }
        return matches;
      });

      if (!isAssigned) {
        return res.status(403).json({
          success: false,
          message: 'Access denied. You are not assigned to this course.'
        });
      }
    }

    const marks = await TermExamMarks.findOne({
      student: studentId,
      course: courseId,
      section: section || null
    })
    .populate('student', 'name roll email')
    .populate('course', 'courseCode courseTitle')
    .populate('enteredBy', 'name email');

    if (!marks) {
      return res.status(404).json({
        success: false,
        message: 'No marks found for this student in this course'
      });
    }

    res.status(200).json({
      success: true,
      data: marks
    });

  } catch (error) {
    console.error('Get term exam marks error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error fetching marks'
    });
  }
};

// Every save and deletion of a student's marks, newest first
exports.getMarkHistory = async (req, res) => {
  try {
    const { studentId, courseId } = req.params;
    const section = req.query.section || null;

    // An admin can still read the history of a course that was deleted
    if (req.user.role === 'teacher') {
      const course = await Course.findById(courseId);
      if (!course) {
        return res.status(404).json({
          success: false,
          message: 'Course not found'
        });
      }

      const isAssigned = course.assignedTeachers.some(assignment =>
        String(assignment.teacher?._id || assignment.teacher) === String(req.user._id)
          && (!section || assignment.section === section)
      );
      if (!isAssigned) {
        return res.status(403).json({
          success: false,
          message: 'Access denied. You are not assigned to this course.'
        });
      }
    }

    const history = await MarkChangeLog.find({ student: studentId, course: courseId, section })
      .sort({ createdAt: -1, _id: -1 })
      .lean();

    res.status(200).json({
      success: true,
      count: history.length,
      data: history
    });

  } catch (error) {
    console.error('Get mark history error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error fetching mark history'
    });
  }
};

exports.getCourseTermExamMarks = async (req, res) => {
  try {
    const { courseId } = req.params;
    const { section } = req.query;

    const course = await Course.findById(courseId);
    if (!course) {
      return res.status(404).json({
        success: false,
        message: 'Course not found'
      });
    }

    if (req.user.role === 'teacher') {
      const isAssigned = course.assignedTeachers.some(assignment => {
        const teacherId = assignment.teacher?._id || assignment.teacher;
        const matches = teacherId.toString() === req.user._id.toString();
        if (section && matches) {
          return assignment.section === section;
        }
        return matches;
      });

      if (!isAssigned) {
        return res.status(403).json({
          success: false,
          message: 'Access denied. You are not assigned to this course.'
        });
      }
    }

    const query = { course: courseId };
    if (section) {
      query.section = section;
    }

    const allMarks = await TermExamMarks.find(query)
      .populate('student', 'name roll email')
      .populate('enteredBy', 'name email')
      .sort({ 'student.roll': 1 });

    res.status(200).json({
      success: true,
      count: allMarks.length,
      data: allMarks
    });

  } catch (error) {
    console.error('Get course term exam marks error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error fetching marks'
    });
  }
};

exports.deleteTermExamMarks = async (req, res) => {
  try {
    const { studentId, courseId } = req.params;
    const { section } = req.query;

    const course = await Course.findById(courseId);
    if (!course) {
      return res.status(404).json({
        success: false,
        message: 'Course not found'
      });
    }

    if (req.user.role === 'teacher') {
      const isAssigned = course.assignedTeachers.some(assignment => {
        const teacherId = assignment.teacher?._id || assignment.teacher;
        const matches = teacherId.toString() === req.user._id.toString();
        if (section && matches) {
          return assignment.section === section;
        }
        return matches;
      });

      if (!isAssigned) {
        return res.status(403).json({
          success: false,
          message: 'Access denied. You are not assigned to this course.'
        });
      }
    }

    const filter = { student: studentId, course: courseId, section: section || null };
    await logMarkDeletions(filter, req.user);
    const marks = await TermExamMarks.findOneAndDelete(filter);

    if (!marks) {
      return res.status(404).json({
        success: false,
        message: 'No marks found to delete'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Marks deleted successfully'
    });

  } catch (error) {
    console.error('Delete term exam marks error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error deleting marks'
    });
  }
};
