const express = require("express");
const cors = require("cors");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");

const app = express();
const PORT = 5000;

// --------------------------------------------------
// BASIC SETUP
// --------------------------------------------------

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const ROOT = __dirname;
const UPLOAD_DIR = path.join(ROOT, "uploads");
const DB_FILE = path.join(ROOT, "database.json");

if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(
        DB_FILE,
        JSON.stringify({
            users: [],
            sellerProfiles: [],
            tenders: [],
            bids: [],
            representations: [],
            orders: [],
            reports: [],
            auditLogs: []
        }, null, 2)
    );
}

// --------------------------------------------------
// DATABASE HELPERS
// --------------------------------------------------

function readDB() {
    try {
        return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    } catch (error) {
        return {
            users: [],
            sellerProfiles: [],
            tenders: [],
            bids: [],
            representations: [],
            orders: [],
            reports: [],
            auditLogs: []
        };
    }
}

function writeDB(db) {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function addAudit(db, action, userEmail, details = {}) {
    db.auditLogs.push({
        id: uuidv4(),
        action,
        userEmail: userEmail || "system",
        details,
        timestamp: new Date().toISOString()
    });
}

// --------------------------------------------------
// FILE UPLOAD
// --------------------------------------------------

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, UPLOAD_DIR);
    },

    filename: function (req, file, cb) {
        const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");

        cb(
            null,
            `${Date.now()}-${uuidv4()}-${safeName}`
        );
    }
});

const upload = multer({
    storage,
    limits: {
        fileSize: 20 * 1024 * 1024
    }
});

// --------------------------------------------------
// FRONTEND
// --------------------------------------------------

app.use(express.static(ROOT));

app.get("/", (req, res) => {
    res.sendFile(path.join(ROOT, "frontnew1.html"));
});

// --------------------------------------------------
// HEALTH CHECK
// --------------------------------------------------

app.get("/api/health", (req, res) => {
    res.json({
        success: true,
        message: "BidGuard AI backend is running",
        time: new Date().toISOString()
    });
});

// --------------------------------------------------
// AUTHENTICATION
// --------------------------------------------------

app.post("/api/auth/register", (req, res) => {
    const db = readDB();

    const {
        name,
        email,
        password,
        role
    } = req.body;

    if (!email || !role) {
        return res.status(400).json({
            success: false,
            message: "Email and role are required"
        });
    }

    const existing = db.users.find(
        u => u.email.toLowerCase() === email.toLowerCase()
    );

    if (existing) {
        return res.json({
            success: true,
            user: existing,
            message: "User already exists"
        });
    }

    const user = {
        id: uuidv4(),
        name: name || email.split("@")[0],
        email,
        password: password || "",
        role,
        createdAt: new Date().toISOString()
    };

    db.users.push(user);

    addAudit(
        db,
        "USER_REGISTERED",
        email,
        { role }
    );

    writeDB(db);

    res.json({
        success: true,
        user
    });
});

app.post("/api/auth/login", (req, res) => {
    const db = readDB();

    const {
        email,
        password,
        role
    } = req.body;

    let user = db.users.find(
        u =>
            u.email.toLowerCase() === String(email).toLowerCase() &&
            u.role === role
    );

    // Prototype convenience:
    // Automatically create account if it does not exist.
    if (!user) {
        user = {
            id: uuidv4(),
            name: String(email).split("@")[0],
            email,
            password: password || "",
            role,
            createdAt: new Date().toISOString()
        };

        db.users.push(user);

        addAudit(
            db,
            "AUTO_REGISTERED_LOGIN",
            email,
            { role }
        );

        writeDB(db);
    }

    res.json({
        success: true,
        user
    });
});

// --------------------------------------------------
// COMMON DASHBOARD
// --------------------------------------------------

app.get("/api/common/dashboard", (req, res) => {
    const db = readDB();

    const now = new Date();

    const activeTenders = db.tenders.filter(t => {
        return new Date(t.participationDeadline) >= now;
    });

    const results = db.tenders
        .filter(t => t.status === "FINALIZED")
        .map(t => ({
            tenderId: t.id,
            title: t.title,
            winner: t.winner || null,
            winnerBidAmount: t.winnerBidAmount || null
        }));

    res.json({
        success: true,

        stats: {
            totalTenders: db.tenders.length,
            activeTenders: activeTenders.length,
            totalCompanies: db.sellerProfiles.length,
            totalBids: db.bids.length,
            humanVerificationNeeded: db.bids.filter(
                b => b.status === "HUMAN_VERIFICATION_NEEDED"
            ).length
        },

        tenders: db.tenders,

        results
    });
});

// --------------------------------------------------
// TENDER CREATION
// --------------------------------------------------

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
        createdBy,
        procurementMode,
        category,
        deliveryLocation,
        msePreference,
        miiPreference
    } = req.body;

    if (!title || !participationDeadline) {
        return res.status(400).json({
            success: false,
            message: "Tender title and participation deadline are required"
        });
    }

    const tender = {
        id: uuidv4(),

        title,
        description: description || "",

        tenderValue: Number(tenderValue) || 0,
        emd: Number(emd) || 0,

        procurementMode:
            procurementMode || "e-Bid",

        category:
            category || "General",

        deliveryLocation:
            deliveryLocation || "",

        msePreference:
            msePreference || false,

        miiPreference:
            miiPreference || false,

        requirements:
            Array.isArray(requirements)
                ? requirements
                : [],

        submissionDeadline:
            submissionDeadline || null,

        participationDeadline,

        createdBy:
            createdBy || "government",

        status: "OPEN",

        participants: [],

        winner: null,

        winnerBidAmount: null,

        createdAt:
            new Date().toISOString()
    };

    db.tenders.push(tender);

    addAudit(
        db,
        "TENDER_CREATED",
        createdBy,
        {
            tenderId: tender.id,
            title
        }
    );

    writeDB(db);

    res.json({
        success: true,
        tender
    });
});

// --------------------------------------------------
// GET ALL TENDERS
// --------------------------------------------------

app.get("/api/tenders", (req, res) => {
    const db = readDB();

    const now = new Date();

    const tenders = db.tenders.map(tender => {

        const expired =
            new Date(tender.participationDeadline) < now;

        if (expired && tender.status === "OPEN") {
            tender.status = "CLOSED";
        }

        const participants =
            db.bids.filter(
                b => b.tenderId === tender.id
            ).length;

        return {
            ...tender,
            participants
        };
    });

    writeDB(db);

    res.json({
        success: true,
        tenders
    });
});

// --------------------------------------------------
// GET SINGLE TENDER
// --------------------------------------------------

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

    const bids = db.bids
        .filter(b => b.tenderId === tender.id)
        .map(safeBid);

    res.json({
        success: true,
        tender,
        bids
    });
});

// --------------------------------------------------
// SELLER PROFILE
// --------------------------------------------------

app.post("/api/company/profile", (req, res) => {
    const db = readDB();

    const {
        companyName,
        email,
        gstin,
        udyam,
        pan,
        experienceYears,
        similarProjects,
        annualTurnover,
        productionCapacity,
        mse,
        mii
    } = req.body;

    if (!companyName || !email) {
        return res.status(400).json({
            success: false,
            message: "Company name and email are required"
        });
    }

    const existingIndex =
        db.sellerProfiles.findIndex(
            p =>
                p.email.toLowerCase() ===
                email.toLowerCase()
        );

    const profile = {
        id:
            existingIndex >= 0
                ? db.sellerProfiles[existingIndex].id
                : uuidv4(),

        companyName,
        email,

        gstin: gstin || "",
        udyam: udyam || "",
        pan: pan || "",

        experienceYears:
            Number(experienceYears) || 0,

        similarProjects:
            Number(similarProjects) || 0,

        annualTurnover:
            Number(annualTurnover) || 0,

        productionCapacity:
            productionCapacity || "",

        mse: Boolean(mse),
        mii: Boolean(mii),

        updatedAt:
            new Date().toISOString()
    };

    if (existingIndex >= 0) {
        db.sellerProfiles[existingIndex] = profile;
    } else {
        db.sellerProfiles.push(profile);
    }

    addAudit(
        db,
        "SELLER_PROFILE_UPDATED",
        email,
        {
            companyName
        }
    );

    writeDB(db);

    res.json({
        success: true,
        profile
    });
});

app.get("/api/company/profile/:email", (req, res) => {
    const db = readDB();

    const profile =
        db.sellerProfiles.find(
            p =>
                p.email.toLowerCase() ===
                req.params.email.toLowerCase()
        );

    res.json({
        success: true,
        profile: profile || null
    });
});

// --------------------------------------------------
// AI PROTOTYPE ANALYSIS
// --------------------------------------------------

function analyzeBid(tender, bid, profile) {

    const requirements =
        Array.isArray(tender.requirements)
            ? tender.requirements
            : [];

    const documentCount =
        bid.documents.length;

    let score = 50;

    const checks = [];

    // ----------------------------------------------
    // DOCUMENT CHECK
    // ----------------------------------------------

    if (requirements.length === 0) {

        score += 20;

        checks.push({
            requirement: "Tender requirements",
            status: "REVIEW",
            reason: "No structured requirements were provided"
        });

    } else if (documentCount >= requirements.length) {

        score += 25;

        checks.push({
            requirement: "Supporting documents",
            status: "REVIEW",
            reason:
                "Document count is sufficient for prototype screening"
        });

    } else {

        score -= 10;

        checks.push({
            requirement: "Supporting documents",
            status: "FAIL",
            reason:
                "Not enough supporting documents were uploaded"
        });
    }

    // ----------------------------------------------
    // COMPANY PROFILE CHECKS
    // ----------------------------------------------

    if (profile) {

        const experienceRequirement =
            requirements.find(r =>
                String(r.text || r)
                    .toLowerCase()
                    .includes("experience")
            );

        if (experienceRequirement) {

            const required =
                extractNumber(
                    experienceRequirement.text || experienceRequirement
                );

            if (
                required !== null &&
                profile.experienceYears >= required
            ) {

                score += 5;

                checks.push({
                    requirement: "Company Experience",
                    status: "COMPLIANT",
                    reason:
                        `${profile.experienceYears} years provided`
                });

            } else {

                checks.push({
                    requirement: "Company Experience",
                    status: "REVIEW",
                    reason:
                        "Experience requires document/profile verification"
                });
            }
        }

        const turnoverRequirement =
            requirements.find(r =>
                String(r.text || r)
                    .toLowerCase()
                    .includes("turnover")
            );

        if (turnoverRequirement) {

            checks.push({
                requirement: "Annual Turnover",
                status: "REVIEW",
                reason:
                    "Turnover certificate/document requires verification"
            });
        }

    } else {

        checks.push({
            requirement: "Company Profile",
            status: "REVIEW",
            reason:
                "Seller profile was not found"
        });
    }

    // ----------------------------------------------
    // FINAL PROTOTYPE SCORE
    // ----------------------------------------------

    score =
        Math.max(
            0,
            Math.min(100, score)
        );

    return {
        score,

        risk:
            score >= 80
                ? "LOW"
                : score >= 60
                    ? "MEDIUM"
                    : "HIGH",

        checks,

        disclaimer:
            "Prototype AI screening only. Document authenticity and final eligibility require human verification."
    };
}

function extractNumber(text) {

    if (!text) {
        return null;
    }

    const match =
        String(text).match(/\d+/);

    return match
        ? Number(match[0])
        : null;
}

// --------------------------------------------------
// COMPANY BID SUBMISSION
// --------------------------------------------------

app.post(
    "/api/company/bids",
    upload.array("documents", 30),
    (req, res) => {

        const db = readDB();

        const {
            tenderId,
            companyName,
            companyEmail,
            bidAmount,
            emd
        } = req.body;

        const tender =
            db.tenders.find(
                t => t.id === tenderId
            );

        if (!tender) {
            return res.status(404).json({
                success: false,
                message: "Tender not found"
            });
        }

        if (
            new Date(tender.participationDeadline)
            < new Date()
        ) {
            return res.status(400).json({
                success: false,
                message: "Tender participation deadline has expired"
            });
        }

        const files =
            req.files || [];

        const documents =
            files.map(file => ({
                id: uuidv4(),
                originalName: file.originalname,
                filename: file.filename,
                path: file.path,
                size: file.size,
                uploadedAt: new Date().toISOString()
            }));

        const profile =
            db.sellerProfiles.find(
                p =>
                    p.email.toLowerCase() ===
                    String(companyEmail).toLowerCase()
            );

        const bid = {
            id: uuidv4(),

            tenderId,

            companyName:
                companyName || "Unknown Company",

            companyEmail:
                companyEmail || "",

            bidAmount:
                Number(bidAmount) || 0,

            emd:
                Number(emd) || 0,

            documents,

            status:
                "HUMAN_VERIFICATION_NEEDED",

            aiResult: null,

            humanDecision: null,

            submittedAt:
                new Date().toISOString(),

            updatedAt:
                new Date().toISOString()
        };

        bid.aiResult =
            analyzeBid(
                tender,
                bid,
                profile
            );

        // Add participant
        if (!Array.isArray(tender.participants)) {
            tender.participants = [];
        }

        if (
            !tender.participants.includes(
                companyEmail
            )
        ) {
            tender.participants.push(
                companyEmail
            );
        }

        db.bids.push(bid);

        addAudit(
            db,
            "BID_SUBMITTED",
            companyEmail,
            {
                tenderId,
                bidId: bid.id
            }
        );

        writeDB(db);

        res.json({
            success: true,
            bid: safeBid(bid)
        });
    }
);

// --------------------------------------------------
// SAFE BID RESPONSE
// --------------------------------------------------

function safeBid(bid) {

    return {
        id: bid.id,
        tenderId: bid.tenderId,
        companyName: bid.companyName,
        companyEmail: bid.companyEmail,
        bidAmount: bid.bidAmount,
        emd: bid.emd,

        documents:
            bid.documents.map(d => ({
                id: d.id,
                originalName: d.originalName,
                size: d.size,
                uploadedAt: d.uploadedAt
            })),

        status: bid.status,

        aiResult:
            bid.aiResult || null,

        humanDecision:
            bid.humanDecision || null,

        submittedAt:
            bid.submittedAt,

        updatedAt:
            bid.updatedAt,

        raPrice:
            bid.raPrice || null
    };
}

// --------------------------------------------------
// COMPANY BID HISTORY
// --------------------------------------------------

app.get("/api/company/:email/bids", (req, res) => {

    const db = readDB();

    const bids =
        db.bids
            .filter(
                b =>
                    b.companyEmail.toLowerCase() ===
                    req.params.email.toLowerCase()
            )
            .map(safeBid);

    res.json({
        success: true,
        bids
    });
});

// --------------------------------------------------
// HUMAN VERIFICATION QUEUE
// --------------------------------------------------

app.get(
    "/api/government/human-verification",
    (req, res) => {

        const db = readDB();

        const bids =
            db.bids
                .filter(
                    b =>
                        b.status ===
                        "HUMAN_VERIFICATION_NEEDED"
                )
                .map(safeBid);

        res.json({
            success: true,
            bids
        });
    }
);

// --------------------------------------------------
// GOVERNMENT HUMAN DECISION
// --------------------------------------------------

app.post(
    "/api/government/verify/:bidId",
    (req, res) => {

        const db = readDB();

        const bid =
            db.bids.find(
                b =>
                    b.id ===
                    req.params.bidId
            );

        if (!bid) {
            return res.status(404).json({
                success: false,
                message: "Bid not found"
            });
        }

        const {
            decision,
            remarks,
            verifiedBy
        } = req.body;

        const allowed = [
            "APPROVE",
            "REJECT",
            "RESUBMIT"
        ];

        if (!allowed.includes(decision)) {
            return res.status(400).json({
                success: false,
                message:
                    "Decision must be APPROVE, REJECT or RESUBMIT"
            });
        }

        if (decision === "APPROVE") {
            bid.status = "HUMAN_CONFIRMED";
        }

        if (decision === "REJECT") {
            bid.status = "REJECTED";
        }

        if (decision === "RESUBMIT") {
            bid.status = "RESUBMISSION_REQUIRED";
        }

        bid.humanDecision = {
            decision,
            remarks: remarks || "",
            verifiedBy:
                verifiedBy || "government",
            verifiedAt:
                new Date().toISOString()
        };

        bid.updatedAt =
            new Date().toISOString();

        addAudit(
            db,
            `BID_${decision}`,
            verifiedBy,
            {
                bidId: bid.id,
                remarks: remarks || ""
            }
        );

        writeDB(db);

        res.json({
            success: true,
            bid: safeBid(bid)
        });
    }
);

// --------------------------------------------------
// COMPANY RESUBMISSION
// --------------------------------------------------

app.post(
    "/api/company/resubmit/:bidId",
    upload.array("documents", 30),
    (req, res) => {

        const db = readDB();

        const bid =
            db.bids.find(
                b =>
                    b.id ===
                    req.params.bidId
            );

        if (!bid) {
            return res.status(404).json({
                success: false,
                message: "Bid not found"
            });
        }

        const files =
            req.files || [];

        const newDocuments =
            files.map(file => ({
                id: uuidv4(),
                originalName: file.originalname,
                filename: file.filename,
                path: file.path,
                size: file.size,
                uploadedAt:
                    new Date().toISOString()
            }));

        bid.documents =
            bid.documents.concat(
                newDocuments
            );

        bid.status =
            "HUMAN_VERIFICATION_NEEDED";

        bid.humanDecision = null;

        bid.updatedAt =
            new Date().toISOString();

        const tender =
            db.tenders.find(
                t => t.id === bid.tenderId
            );

        const profile =
            db.sellerProfiles.find(
                p =>
                    p.email.toLowerCase() ===
                    bid.companyEmail.toLowerCase()
            );

        if (tender) {
            bid.aiResult =
                analyzeBid(
                    tender,
                    bid,
                    profile
                );
        }

        addAudit(
            db,
            "BID_RESUBMITTED",
            bid.companyEmail,
            {
                bidId: bid.id
            }
        );

        writeDB(db);

        res.json({
            success: true,
            bid: safeBid(bid)
        });
    }
);

// --------------------------------------------------
// REVERSE AUCTION PRICE REVISION
// --------------------------------------------------

app.post(
    "/api/company/revise-price/:bidId",
    (req, res) => {

        const db = readDB();

        const bid =
            db.bids.find(
                b =>
                    b.id ===
                    req.params.bidId
            );

        if (!bid) {
            return res.status(404).json({
                success: false,
                message: "Bid not found"
            });
        }

        const newPrice =
            Number(req.body.newPrice);

        if (!newPrice || newPrice <= 0) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid revised price"
            });
        }

        bid.raPrice = newPrice;

        bid.updatedAt =
            new Date().toISOString();

        addAudit(
            db,
            "REVERSE_AUCTION_PRICE_REVISED",
            bid.companyEmail,
            {
                bidId: bid.id,
                newPrice
            }
        );

        writeDB(db);

        res.json({
            success: true,
            bid: safeBid(bid)
        });
    }
);

// --------------------------------------------------
// TOP 10 CONFIRMED COMPANIES
// --------------------------------------------------

app.get(
    "/api/government/top-bidders/:tenderId",
    (req, res) => {

        const db = readDB();

        const bids =
            db.bids
                .filter(
                    b =>
                        b.tenderId ===
                        req.params.tenderId &&
                        b.status ===
                        "HUMAN_CONFIRMED"
                )
                .sort((a, b) => {

                    const scoreA =
                        a.aiResult?.score || 0;

                    const scoreB =
                        b.aiResult?.score || 0;

                    if (scoreA !== scoreB) {
                        return scoreB - scoreA;
                    }

                    const priceA =
                        a.raPrice ||
                        a.bidAmount ||
                        Infinity;

                    const priceB =
                        b.raPrice ||
                        b.bidAmount ||
                        Infinity;

                    return priceA - priceB;
                })
                .slice(0, 10)
                .map(safeBid);

        res.json({
            success: true,
            bidders: bids
        });
    }
);

// --------------------------------------------------
// REPRESENTATION / GRIEVANCE
// --------------------------------------------------

app.post(
    "/api/company/representation",
    (req, res) => {

        const db = readDB();

        const {
            tenderId,
            bidId,
            companyEmail,
            subject,
            message
        } = req.body;

        const representation = {
            id: uuidv4(),

            tenderId,
            bidId: bidId || null,

            companyEmail,

            subject:
                subject || "Representation",

            message:
                message || "",

            status: "OPEN",

            createdAt:
                new Date().toISOString()
        };

        db.representations.push(
            representation
        );

        addAudit(
            db,
            "REPRESENTATION_SUBMITTED",
            companyEmail,
            {
                tenderId,
                bidId
            }
        );

        writeDB(db);

        res.json({
            success: true,
            representation
        });
    }
);

// --------------------------------------------------
// GOVERNMENT FINALIZE TENDER
// --------------------------------------------------

app.post(
    "/api/government/finalize/:tenderId",
    (req, res) => {

        const db = readDB();

        const tender =
            db.tenders.find(
                t =>
                    t.id ===
                    req.params.tenderId
            );

        if (!tender) {
            return res.status(404).json({
                success: false,
                message: "Tender not found"
            });
        }

        const {
            winnerBidId,
            finalizedBy
        } = req.body;

        if (!winnerBidId) {
            return res.status(400).json({
                success: false,
                message:
                    "Government must select a winner"
            });
        }

        const winner =
            db.bids.find(
                b =>
                    b.id === winnerBidId &&
                    b.tenderId === tender.id
            );

        if (!winner) {
            return res.status(404).json({
                success: false,
                message:
                    "Selected winning bid was not found"
            });
        }

        if (
            winner.status !==
            "HUMAN_CONFIRMED"
        ) {
            return res.status(400).json({
                success: false,
                message:
                    "Only human-confirmed bids can be selected"
            });
        }

        // Mark other confirmed bids as not selected
        db.bids
            .filter(
                b =>
                    b.tenderId === tender.id &&
                    b.id !== winner.id
            )
            .forEach(
                b => {
                    if (
                        b.status ===
                        "HUMAN_CONFIRMED"
                    ) {
                        b.status =
                            "NOT_SELECTED";
                    }
                }
            );

        winner.status =
            "SELECTED";

        const finalPrice =
            winner.raPrice ||
            winner.bidAmount;

        tender.status =
            "FINALIZED";

        tender.winner =
            winner.companyName;

        tender.winnerBidId =
            winner.id;

        tender.winnerBidAmount =
            finalPrice;

        tender.finalizedAt =
            new Date().toISOString();

        tender.finalizedBy =
            finalizedBy || "government";

        // ------------------------------------------
        // CREATE ORDER
        // ------------------------------------------

        const order = {
            id: uuidv4(),

            tenderId: tender.id,

            bidId: winner.id,

            companyName:
                winner.companyName,

            companyEmail:
                winner.companyEmail,

            amount:
                finalPrice,

            status:
                "ORDER_CREATED",

            paymentStatus:
                "PENDING",

            fulfillmentStatus:
                "PENDING",

            createdAt:
                new Date().toISOString()
        };

        db.orders.push(order);

        // ------------------------------------------
        // FINAL REPORT
        // ------------------------------------------

        const tenderBids =
            db.bids.filter(
                b =>
                    b.tenderId ===
                    tender.id
            );

        const report = {
            id: uuidv4(),

            tenderId:
                tender.id,

            title:
                tender.title,

            totalParticipants:
                tenderBids.length,

            humanConfirmed:
                tenderBids.filter(
                    b =>
                        b.status ===
                        "HUMAN_CONFIRMED" ||
                        b.status === "SELECTED"
                ).length,

            winner:
                winner.companyName,

            winningAmount:
                finalPrice,

            generatedAt:
                new Date().toISOString()
        };

        db.reports.push(report);

        addAudit(
            db,
            "TENDER_FINALIZED",
            finalizedBy,
            {
                tenderId: tender.id,
                winner: winner.companyName,
                winnerBidId: winner.id
            }
        );

        writeDB(db);

        res.json({
            success: true,

            tender,

            winner:
                safeBid(winner),

            order,

            report
        });
    }
);

// --------------------------------------------------
// ORDERS
// --------------------------------------------------

app.get(
    "/api/government/orders",
    (req, res) => {

        const db = readDB();

        res.json({
            success: true,
            orders: db.orders
        });
    }
);

app.get(
    "/api/company/:email/orders",
    (req, res) => {

        const db = readDB();

        const orders =
            db.orders.filter(
                o =>
                    o.companyEmail.toLowerCase() ===
                    req.params.email.toLowerCase()
            );

        res.json({
            success: true,
            orders
        });
    }
);

// --------------------------------------------------
// UPDATE ORDER STATUS
// --------------------------------------------------

app.post(
    "/api/government/orders/:orderId/update",
    (req, res) => {

        const db = readDB();

        const order =
            db.orders.find(
                o =>
                    o.id ===
                    req.params.orderId
            );

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order not found"
            });
        }

        const {
            status,
            paymentStatus,
            fulfillmentStatus,
            updatedBy
        } = req.body;

        if (status) {
            order.status = status;
        }

        if (paymentStatus) {
            order.paymentStatus =
                paymentStatus;
        }

        if (fulfillmentStatus) {
            order.fulfillmentStatus =
                fulfillmentStatus;
        }

        order.updatedAt =
            new Date().toISOString();

        addAudit(
            db,
            "ORDER_UPDATED",
            updatedBy || "government",
            {
                orderId: order.id
            }
        );

        writeDB(db);

        res.json({
            success: true,
            order
        });
    }
);

// --------------------------------------------------
// GOVERNMENT DASHBOARD
// --------------------------------------------------

app.get(
    "/api/government/dashboard",
    (req, res) => {

        const db = readDB();

        const humanVerification =
            db.bids.filter(
                b =>
                    b.status ===
                    "HUMAN_VERIFICATION_NEEDED"
            );

        const confirmed =
            db.bids.filter(
                b =>
                    b.status ===
                    "HUMAN_CONFIRMED"
            );

        res.json({
            success: true,

            stats: {
                totalTenders:
                    db.tenders.length,

                openTenders:
                    db.tenders.filter(
                        t =>
                            t.status ===
                            "OPEN"
                    ).length,

                totalBids:
                    db.bids.length,

                humanVerification:
                    humanVerification.length,

                confirmedBids:
                    confirmed.length,

                finalizedTenders:
                    db.tenders.filter(
                        t =>
                            t.status ===
                            "FINALIZED"
                    ).length
            },

            tenders:
                db.tenders,

            humanVerification,

            orders:
                db.orders
        });
    }
);

// --------------------------------------------------
// REPORT
// --------------------------------------------------

app.get(
    "/api/government/report/:tenderId",
    (req, res) => {

        const db = readDB();

        const report =
            db.reports
                .filter(
                    r =>
                        r.tenderId ===
                        req.params.tenderId
                )
                .pop();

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

// --------------------------------------------------
// AUDIT LOG
// --------------------------------------------------

app.get(
    "/api/government/audit",
    (req, res) => {

        const db = readDB();

        res.json({
            success: true,

            auditLogs:
                db.auditLogs
                    .slice()
                    .reverse()
        });
    }
);

// --------------------------------------------------
// START SERVER
// --------------------------------------------------

app.listen(PORT, () => {

    console.log(
        `BidGuard AI server running at http://localhost:${PORT}`
    );

    console.log(
        "GeM-style procurement backend is ready."
    );
});