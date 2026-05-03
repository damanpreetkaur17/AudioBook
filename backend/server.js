require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const connectDB = require('./config/db');
const { initSocket } = require('./socket');

// ─── Connect to MongoDB ───────────────────────────────────────────────────────
connectDB();
const app = express();

// --- DYNAMIC CORS ---
const allowedOrigins = [
    'http://localhost:5173',
    'http://localhost:5174',
    'http://localhost:3000',
    'http://127.0.0.1:5173',
    process.env.FRONTEND_URL // Useful for production
];

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(cors({
    origin: function (origin, callback) {
        // Allow: 1. No origin (Mobile/Postman), 2. Explicit list, 3. Any Local Network IP
        if (!origin || allowedOrigins.indexOf(origin) !== -1 || origin.startsWith('http://192.168.')) {
            callback(null, true);
        } else {
            console.log("Blocked by CORS:", origin);
            callback(new Error('Not allowed by CORS'));
        }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ─── Static files ────────────────────────────────────────────────────────────
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// ─── API Routes ───────────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
    res.status(200).json({
        success: true,
        message: 'AccessLearn API is running',
        timestamp: new Date().toISOString()
    });
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/materials', require('./routes/materials'));
app.use('/api/quizzes', require('./routes/quizzes'));
app.use('/api/progress', require('./routes/progress'));
app.use('/api/analytics', require('./routes/analytics'));
app.use('/api/announcements', require('./routes/announcements'));

// ─── 404 handler ─────────────────────────────────────────────────────────────
app.use((req, res) => {
    res.status(404).json({ success: false, message: `Route ${req.originalUrl} not found` });
});

// ─── Global error handler (Restored for Workflow Integrity) ──────────────────
app.use((err, req, res, next) => {
    // Multer/File errors
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ success: false, message: 'File too large' });

    // Mongoose Validation errors
    if (err.name === 'ValidationError') {
        const messages = Object.values(err.errors).map(e => e.message);
        return res.status(400).json({ success: false, message: messages.join(', ') });
    }

    // Duplicate Key (e.g. Email already exists)
    if (err.code === 11000) return res.status(400).json({ success: false, message: 'Data already exists' });

    res.status(err.statusCode || 500).json({
        success: false,
        message: err.message || 'Internal Server Error',
    });
});

// ─── Start server ─────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;

// Listen on 0.0.0.0 is key for cross-device access
const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n🚀 AccessLearn API running on http://0.0.0.0:${PORT}`);
});

// ─── Socket.IO Setup ──────────────────────────────────────────────────────────
const io = initSocket(server);

process.on('unhandledRejection', (err) => {
    console.error('Unhandled Rejection:', err.message);
    server.close(() => process.exit(1));
});