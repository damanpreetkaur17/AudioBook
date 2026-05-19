const Material = require('../models/Material');
const Progress = require('../models/Progress');
const path = require('path');
const fs = require('fs');

// ─── GET /api/materials ───────────────────────────────────────────────────────
const getMaterials = async (req, res) => {
    const { subject, gradeLevel, status, search } = req.query;
    const filter = {};

    if (req.user.role === 'teacher') {
        filter.teacher = req.user._id;
        if (status) filter.status = status;
        else filter.status = { $in: ['draft', 'processing', 'published'] };
    } else {
        filter.status = 'published';
        filter.isPublished = true;
    }

    if (subject) filter.subject = subject;
    if (gradeLevel) filter.gradeLevel = gradeLevel;
    if (search) filter.$text = { $search: search };

    const materials = await Material.find(filter)
        .populate('teacher', 'name email')
        .sort({ createdAt: -1 });

    res.status(200).json({ success: true, count: materials.length, data: materials });
};

// ─── GET /api/materials/:id ───────────────────────────────────────────────────
const getMaterial = async (req, res) => {
    const material = await Material.findById(req.params.id).populate('teacher', 'name email');
    if (!material) {
        return res.status(404).json({ success: false, message: 'Material not found' });
    }
    material.totalViews += 1;
    await material.save({ validateBeforeSave: false });
    res.status(200).json({ success: true, data: material });
};

// ─── POST /api/materials ──────────────────────────────────────────────────────
const createMaterial = async (req, res) => {
    const { title, description, subject, gradeLevel, chapter, teacherNotes, tags } = req.body;

    if (!title || !subject || !gradeLevel) {
        return res.status(400).json({ success: false, message: 'Title, subject and gradeLevel are required' });
    }

    const materialData = {
        title,
        description: description || '',
        subject,
        gradeLevel,
        chapter: chapter || '',
        teacherNotes: teacherNotes || '',
        tags: tags ? (Array.isArray(tags) ? tags : tags.split(',').map(t => t.trim())) : [],
        teacher: req.user._id,
        status: 'draft',
    };

    if (req.file) {
        const rawPath = req.file.path || req.file.secure_url || '';
        if (rawPath.startsWith('http')) {
            materialData.pdfUrl = rawPath;
        } else {
            materialData.pdfUrl = `/uploads/pdfs/${req.file.filename || path.basename(rawPath)}`;
        }
        materialData.pdfPublicId = req.file.filename || req.file.public_id || '';
    }

    const material = await Material.create(materialData);

    // Call the new Stub version of extractChaptersOnly
    if (material.pdfUrl) {
        const ttsService = require('../services/ttsService');
        ttsService.extractChaptersOnly(material).then(async (chapters) => {
            if (chapters.length > 0) {
                await Material.findByIdAndUpdate(material._id, { chapters }, { validateBeforeSave: false });
            }
        }).catch(err => console.warn('Chapter detection skipped:', err.message));
    }

    res.status(201).json({ success: true, data: material });
};

// ─── PUT /api/materials/:id ───────────────────────────────────────────────────
const updateMaterial = async (req, res) => {
    let material = await Material.findById(req.params.id);
    if (!material) return res.status(404).json({ success: false, message: 'Material not found' });

    if (material.teacher.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
        return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    const updates = req.body;
    if (updates.isPublished === true || updates.isPublished === 'true') {
        updates.status = 'published';
    }

    material = await Material.findByIdAndUpdate(req.params.id, updates, {
        new: true,
        runValidators: true,
    });

    res.status(200).json({ success: true, data: material });
};

// ─── DELETE /api/materials/:id ────────────────────────────────────────────────
const deleteMaterial = async (req, res) => {
    const material = await Material.findById(req.params.id);
    if (!material) return res.status(404).json({ success: false, message: 'Material not found' });

    if (material.teacher.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
        return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    const cleanLocal = (url) => {
        if (url && url.startsWith('/')) {
            const localPath = path.join(__dirname, '..', url);
            if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
        }
    };
    cleanLocal(material.pdfUrl);
    cleanLocal(material.audioUrl);

    await material.deleteOne();
    res.status(200).json({ success: true, message: 'Material deleted successfully' });
};

// ─── POST /api/materials/:id/generate-audio ───────────────────────────────────
const generateAudio = async (req, res) => {
    const material = await Material.findById(req.params.id);
    if (!material) return res.status(404).json({ success: false, message: 'Material not found' });

    const ttsService = require('../services/ttsService');
    material.status = 'processing';
    await material.save({ validateBeforeSave: false });

    try {
        // Trigger the new Gemini-First multimodal generation
        const result = await ttsService.generateFromMaterial(material, req.user._id);

        material.audioUrl = result.audioUrl;
        material.transcript = result.transcript || '';
        material.status = 'published';
        material.isPublished = true;
        material.chapters = result.chapters || [];

        await material.save({ validateBeforeSave: false });

        res.status(200).json({
            success: true,
            message: 'Audio generated via Gemini Multimodal',
            data: material,
        });
    } catch (error) {
        material.status = 'draft';
        await material.save({ validateBeforeSave: false });
        res.status(500).json({ success: false, message: `Audio generation failed: ${error.message}` });
    }
};

// ─── POST /api/materials/:id/generate-quiz ────────────────────────────────────
const generateQuizFromMaterial = async (req, res) => {
    try {
        const material = await Material.findById(req.params.id);
        if (!material) return res.status(404).json({ success: false, message: 'Material not found' });

        const Quiz = require('../models/Quiz');

        // 1. DATA SOURCE FALLBACK
        // Gemini returns transcript but no chapters. We force a segment for the loop to run.
        let segments = [];
        if (material.chapters && material.chapters.length > 0) {
            segments = material.chapters;
        } else if (material.transcript) {
            console.log("📝 No chapters found, generating quiz from full transcript fallback.");
            segments = [{ title: 'Main Content', transcript: material.transcript }];
        }

        if (segments.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'No content found. Please generate audio/transcript first.',
            });
        }

        const questions = [];

        // 2. QUESTION GENERATION LOOP
        for (const seg of segments) {
            const text = seg.transcript || '';
            if (text.length < 100) continue;

            // Split into clean sentences
            const sentences = text
                .split(/[.!?]+/)
                .map(s => s.trim())
                .filter(s => s.split(' ').length > 10 && s.length < 300);

            // Limit questions per segment (especially important for the single-transcript fallback)
            const maxQuestionsPerSeg = segments.length === 1 ? 10 : 2;

            for (let i = 0; i < Math.min(maxQuestionsPerSeg, sentences.length); i++) {
                const sentence = sentences[i];
                const words = sentence.split(' ');

                // Identify "Content Words" (nouns/adjectives longer than 5 chars)
                const contentWords = words.filter(w =>
                    w.length > 5 &&
                    !['because', 'through', 'between', 'should'].includes(w.toLowerCase())
                );

                if (contentWords.length < 1) continue;

                // Pick a keyword to hide
                const answer = contentWords[Math.floor(Math.random() * contentWords.length)].replace(/[^a-zA-Z]/g, '');

                // 3. IMPROVED DISTRACTORS
                // Provide generic academic distractors if we can't find unique ones in the text
                const generalDistractors = ['Concept', 'Function', 'Process', 'System', 'Theory', 'Method'];
                const filteredDistractors = generalDistractors.filter(d => d.toLowerCase() !== answer.toLowerCase());

                const options = [answer, ...filteredDistractors.slice(0, 3)];
                const correctIdx = 0; // The UI should shuffle these

                questions.push({
                    questionText: `Complete the following based on the text: "${sentence.replace(new RegExp(`\\b${answer}\\b`, 'i'), '__________')}"`,
                    options,
                    correctAnswer: correctIdx,
                    explanation: `The correct term used in the context is "${answer}".`,
                    points: 1
                });
            }
        }

        if (questions.length === 0) {
            return res.status(400).json({ success: false, message: "Could not extract enough complex sentences for a quiz." });
        }

        // 4. SAVE QUIZ
        const quiz = await Quiz.create({
            title: `Quiz: ${material.title}`,
            material: material._id,
            subject: material.subject,
            gradeLevel: material.gradeLevel,
            questions: questions.slice(0, 10), // Limit to 10 questions total
            teacher: req.user._id,
            isPublished: true
        });

        res.status(201).json({ success: true, data: quiz });

    } catch (error) {
        console.error("Quiz Error:", error);
        res.status(500).json({ success: false, message: error.message });
    }
};

// ─── GET /api/materials/:id/stream ───────────────────────────────────────────
const streamAudio = async (req, res) => {
    const material = await Material.findById(req.params.id);
    if (!material || !material.audioUrl) {
        return res.status(404).json({ success: false, message: 'Audio not found' });
    }
    streamLocalAudio(material.audioUrl, req, res);
};

// ─── Helper: stream local audio ─────────────────────────────────────────────
function streamLocalAudio(audioUrl, req, res) {
    if (audioUrl.startsWith('http')) return res.redirect(audioUrl);

    const audioPath = path.join(__dirname, '..', audioUrl);
    if (!fs.existsSync(audioPath)) return res.status(404).send('File not found');

    const stat = fs.statSync(audioPath);
    const range = req.headers.range;

    if (range) {
        const parts = range.replace(/bytes=/, "").split("-");
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
        res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': (end - start) + 1,
            'Content-Type': 'audio/mpeg',
        });
        fs.createReadStream(audioPath, { start, end }).pipe(res);
    } else {
        res.writeHead(200, {
            'Content-Length': stat.size,
            'Content-Type': 'audio/mpeg',
        });
        fs.createReadStream(audioPath).pipe(res);
    }
}

module.exports = {
    getMaterials, getMaterial, createMaterial, updateMaterial,
    deleteMaterial, generateAudio, streamAudio, generateQuizFromMaterial,
};