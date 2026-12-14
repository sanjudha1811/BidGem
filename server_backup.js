const express = require("express");
const cors = require("cors");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");

const app = express();
const PORT = 5000;

// --------------------
// Basic configuration
// --------------------
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve frontnew1.html and other files from this same folder
app.use(express.static(__dirname));

// --------------------
// Database
// --------------------
const DB_FILE = path.join(__dirname, "database.json");
const UPLOAD_DIR = path.join(__dirname, "uploads");

if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

function readDB() {
    try {
        return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    } catch (error) {
        return {
            users: [],
            tenders: [],
            bids: [],
            documents: [],
            reports: [],
            auditLogs: []
        };
    }
}

function writeDB(data) {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

// --------------------
// File upload
// --------------------
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, UPLOAD_DIR);
    },

    filename: function (req, file, cb) {
        const uniqueName =
            Date.now() + "-" + uuidv4() + path.extname(file.originalname);

        cb(null, uniqueName);
    }
});

const upload = multer({
    storage: storage
});

// --------------------
// Home page
// --------------------
app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "frontnew1.html"));
});

// --------------------
// AUTHENTICATION
// --------------------

// Register
app.post("/api/auth/register", (req, res) => {
    const db = readDB();

    const {
        name,
        email,
        password,
        role
    } = req.body;

    if (!email || !password || !role) {
        return res.status(400).json({
            success: false,
            message: "Email, password and role are required"
        });
    }

    const existingUser = db.users.find(
        user => user.email.toLowerCase() === email.toLowerCase()
    );

    if (existingUser) {
        return res.status(400).json({
            success: false,
            message: "User already exists"
        });
    }

    const user = {
        id: uuidv4(),
        name: name || "",
        email,
        password,
        role,
        createdAt: new Date().toISOString()
    };

    db.users.push(user);
    writeDB(db);

    res.json({
        success: true,
        message: "Registration successful",
        user
    });
});

// Login
app.post("/api/auth/login", (req, res) => {
    const db = readDB();

    const {
        email,
        password,
        role
    } = req.body;

    const user = db.users.find(
        u =>
            u.email.toLowerCase() === email.toLowerCase() &&
            u.password === password &&
            u.role === role
    );

    if (!user) {
        return res.status(401).json({
            success: false,
            message: "Invalid email, password or role"
        });
    }

    res.json({
        success: true,
        message: "Login successful",
        user
    });
});

// --------------------
// GOVERNMENT - CREATE TENDER
// --------------------

app.post("/api/government/tenders", (req, res) => {
    const db = readDB();

    const {
        title,
        description,
        tenderValue,
        emd,
        submissionDeadline,
        participationDeadline,
        requirements,
        createdBy
    } = req.body;

    if (!title) {
        return res.status(400).json({
            success: false,
            message: "Tender title is required"
        });
    }

    const tender = {
        id: uuidv4(),
        title,
        description: description || "",
        tenderValue: Number(tenderValue) || 0,
        emd: Number(emd) || 0,
        submissionDeadline,
        participationDeadline,
        requirements: requirements || [],
        createdBy: createdBy || "Government",
        status: "OPEN",
        createdAt: new Date().toISOString()
    };

    db.tenders.push(tender);

    db.auditLogs.push({
        id: uuidv4(),
        action: "TENDER_CREATED",
        tenderId: tender.id,
        createdAt: new Date().toISOString()
    });

    writeDB(db);

    res.json({
        success: true,
        message: "Tender created successfully",
        tender
    });
});

// --------------------
// GET ALL TENDERS
// --------------------

app.get("/api/tenders", (req, res) => {
    const db = readDB();

    res.json({
        success: true,
        tenders: db.tenders
    });
});

// --------------------
// GET SINGLE TENDER
// --------------------

app.get("/api/tenders/:id", (req, res) => {
    const db = readDB();

    const tender = db.tenders.find(
        t => t.id === req.params.id
    );

    if (!tender) {
        return res.status(404).json({
            success: false,
            message: "Tender not found"
        });
    }

    res.json({
        success: true,
        tender
    });
});

// --------------------
// AI ANALYSIS SIMULATION
// --------------------

function performAIAnalysis(tender, documents) {

    const requiredCount = tender.requirements
        ? tender.requirements.length
        : 0;

    const uploadedCount = documents.length;

    let status = "REVIEW";
    let score = 85;
    let reason = "Documents require human verification.";

    if (uploadedCount < requiredCount) {
        status = "FAIL";
        score = 50;

        reason =
            "Required documents are missing. Company must resubmit.";
    } else if (requiredCount === 0) {
        status = "REVIEW";
        score = 80;

        reason =
            "No specific requirements were configured. Human verification required.";
    }

    return {
        status,
        score,
        reason,
        analyzedAt: new Date().toISOString()
    };
}

// --------------------
// COMPANY - SUBMIT BID
// --------------------

app.post(
    "/api/company/bids",
    upload.array("documents"),
    (req, res) => {

        const db = readDB();

        const {
            tenderId,
            companyName,
            companyEmail,
            bidAmount,
            emd
        } = req.body;

        const tender = db.tenders.find(
            t => t.id === tenderId
        );

        if (!tender) {
            return res.status(404).json({
                success: false,
                message: "Tender not found"
            });
        }

        const files = req.files || [];

        const documentRecords = files.map(file => {

            const document = {
                id: uuidv4(),
                tenderId,
                originalName: file.originalname,
                filename: file.filename,
                path: file.path,
                uploadedAt: new Date().toISOString(),
                status: "UPLOADED"
            };

            db.documents.push(document);

            return document;
        });

        const aiResult = performAIAnalysis(
            tender,
            documentRecords
        );

        const bid = {
            id: uuidv4(),
            tenderId,
            companyName,
            companyEmail,
            bidAmount: Number(bidAmount) || 0,
            emd: Number(emd) || 0,
            documents: documentRecords.map(d => d.id),

            aiStatus: aiResult.status,
            complianceScore: aiResult.score,
            aiReason: aiResult.reason,

            humanStatus: "PENDING",

            finalStatus: "PENDING",

            submittedAt: new Date().toISOString()
        };

        db.bids.push(bid);

        db.auditLogs.push({
            id: uuidv4(),
            action: "BID_SUBMITTED",
            tenderId,
            bidId: bid.id,
            companyEmail,
            createdAt: new Date().toISOString()
        });

        writeDB(db);

        res.json({
            success: true,
            message: "Bid submitted successfully",
            bid
        });
    }
);

// --------------------
// COMPANY - MY BIDS
// --------------------

app.get("/api/company/:email/bids", (req, res) => {

    const db = readDB();

    const bids = db.bids.filter(
        bid =>
            bid.companyEmail.toLowerCase() ===
            req.params.email.toLowerCase()
    );

    res.json({
        success: true,
        bids
    });
});

// --------------------
// GOVERNMENT - HUMAN VERIFICATION QUEUE
// --------------------

app.get("/api/government/human-verification", (req, res) => {

    const db = readDB();

    const pending = db.bids.filter(
        bid =>
            bid.aiStatus === "REVIEW" &&
            bid.humanStatus === "PENDING"
    );

    res.json({
        success: true,
        bids: pending
    });
});

// --------------------
// GOVERNMENT - VERIFY BID
// --------------------

app.post("/api/government/verify/:bidId", (req, res) => {

    const db = readDB();

    const bid = db.bids.find(
        b => b.id === req.params.bidId
    );

    if (!bid) {
        return res.status(404).json({
            success: false,
            message: "Bid not found"
        });
    }

    const {
        decision,
        comment
    } = req.body;

    if (decision === "approve") {

        bid.humanStatus = "APPROVED";
        bid.finalStatus = "VERIFIED";
        bid.humanComment =
            comment || "Approved by government officer.";

    } else if (decision === "reject") {

        bid.humanStatus = "REJECTED";
        bid.finalStatus = "REJECTED";
        bid.humanComment =
            comment || "Rejected by government officer.";

    } else if (decision === "resubmit") {

        bid.humanStatus = "RESUBMISSION_REQUIRED";
        bid.finalStatus = "RESUBMISSION_REQUIRED";
        bid.humanComment =
            comment || "Please upload corrected documents.";

    } else {

        return res.status(400).json({
            success: false,
            message: "Invalid decision"
        });
    }

    db.auditLogs.push({
        id: uuidv4(),
        action: "HUMAN_VERIFICATION",
        bidId: bid.id,
        decision,
        comment,
        createdAt: new Date().toISOString()
    });

    writeDB(db);

    res.json({
        success: true,
        message: "Verification updated",
        bid
    });
});

// --------------------
// COMPANY - RESUBMIT
// --------------------

app.post(
    "/api/company/resubmit/:bidId",
    upload.array("documents"),
    (req, res) => {

        const db = readDB();

        const bid = db.bids.find(
            b => b.id === req.params.bidId
        );

        if (!bid) {
            return res.status(404).json({
                success: false,
                message: "Bid not found"
            });
        }

        const files = req.files || [];

        const newDocuments = files.map(file => {

            const document = {
                id: uuidv4(),
                tenderId: bid.tenderId,
                bidId: bid.id,
                originalName: file.originalname,
                filename: file.filename,
                path: file.path,
                uploadedAt: new Date().toISOString(),
                status: "RESUBMITTED"
            };

            db.documents.push(document);

            return document;
        });

        bid.documents.push(
            ...newDocuments.map(d => d.id)
        );

        bid.aiStatus = "REVIEW";
        bid.humanStatus = "PENDING";
        bid.finalStatus = "PENDING";
        bid.aiReason =
            "Resubmitted documents are waiting for verification.";

        db.auditLogs.push({
            id: uuidv4(),
            action: "DOCUMENT_RESUBMITTED",
            bidId: bid.id,
            createdAt: new Date().toISOString()
        });

        writeDB(db);

        res.json({
            success: true,
            message: "Documents resubmitted successfully",
            bid
        });
    }
);

// --------------------
// GOVERNMENT - FINALIZE TENDER
// --------------------

app.post(
    "/api/government/finalize/:tenderId",
    (req, res) => {

        const db = readDB();

        const tender = db.tenders.find(
            t => t.id === req.params.tenderId
        );

        if (!tender) {
            return res.status(404).json({
                success: false,
                message: "Tender not found"
            });
        }

        const tenderBids = db.bids.filter(
            bid =>
                bid.tenderId === tender.id &&
                bid.humanStatus === "APPROVED"
        );

        if (tenderBids.length === 0) {
            return res.status(400).json({
                success: false,
                message: "No approved bids available for finalization"
            });
        }

        // Highest compliance score first
        // If scores are equal, lowest bid amount wins
        tenderBids.sort((a, b) => {

            if (b.complianceScore !== a.complianceScore) {
                return b.complianceScore - a.complianceScore;
            }

            return a.bidAmount - b.bidAmount;
        });

        const winner = tenderBids[0];

        tenderBids.forEach(bid => {

            if (bid.id === winner.id) {
                bid.finalStatus = "SELECTED";
            } else {
                bid.finalStatus = "NOT_SELECTED";
            }
        });

        tender.status = "FINALIZED";

        const report = {
            id: uuidv4(),
            tenderId: tender.id,
            tenderTitle: tender.title,
            winner: {
                companyName: winner.companyName,
                bidAmount: winner.bidAmount,
                complianceScore: winner.complianceScore
            },
            totalParticipants: db.bids.filter(
                b => b.tenderId === tender.id
            ).length,
            finalizedAt: new Date().toISOString()
        };

        db.reports.push(report);

        db.auditLogs.push({
            id: uuidv4(),
            action: "TENDER_FINALIZED",
            tenderId: tender.id,
            winnerBidId: winner.id,
            createdAt: new Date().toISOString()
        });

        writeDB(db);

        res.json({
            success: true,
            message: "Tender finalized successfully",
            report
        });
    }
);

// --------------------
// GOVERNMENT - REPORT
// --------------------

app.get(
    "/api/government/report/:tenderId",
    (req, res) => {

        const db = readDB();

        const report = db.reports.find(
            r => r.tenderId === req.params.tenderId
        );

        if (!report) {
            return res.status(404).json({
                success: false,
                message: "Report not found"
            });
        }

        res.json({
            success: true,
            report
        });
    }
);

// --------------------
// GOVERNMENT - AUDIT LOG
// --------------------

app.get("/api/government/audit", (req, res) => {

    const db = readDB();

    res.json({
        success: true,
        auditLogs: db.auditLogs
    });
});

// --------------------
// GOVERNMENT DASHBOARD
// --------------------

app.get("/api/government/dashboard", (req, res) => {

    const db = readDB();

    const tenders = db.tenders;

    const totalTenders = tenders.length;

    const ongoingTenders = tenders.filter(
        t => t.status === "OPEN"
    ).length;

    const totalBids = db.bids.length;

    const humanVerificationNeeded =
        db.bids.filter(
            b =>
                b.aiStatus === "REVIEW" &&
                b.humanStatus === "PENDING"
        ).length;

    res.json({
        success: true,

        statistics: {
            totalTenders,
            ongoingTenders,
            totalBids,
            humanVerificationNeeded
        },

        tenders,
        bids: db.bids
    });
});

// --------------------
// COMMON DASHBOARD
// --------------------

app.get("/api/common/dashboard", (req, res) => {

    const db = readDB();

    const data = db.tenders.map(tender => {

        const bids = db.bids.filter(
            bid => bid.tenderId === tender.id
        );

        const report = db.reports.find(
            r => r.tenderId === tender.id
        );

        return {
            ...tender,

            participatingCompanies: bids.map(
                bid => ({
                    companyName: bid.companyName,
                    bidAmount: bid.bidAmount,
                    aiStatus: bid.aiStatus,
                    complianceScore: bid.complianceScore,
                    humanStatus: bid.humanStatus,
                    finalStatus: bid.finalStatus
                })
            ),

            finalResult: report || null
        };
    });

    res.json({
        success: true,
        tenders: data
    });
});

// --------------------
// SERVER START
// --------------------

app.listen(PORT, () => {

    console.log(
        `BidGuard AI Server running at http://localhost:${PORT}`
    );

});node