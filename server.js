// server.js
import express from "express";
import http from "http";
import cors from "cors";
import { Server } from "socket.io";
import pool, { testDB } from "./db.js";

const app = express();
const server = http.createServer(app);

// ================================
// SOCKET.IO SERVER
// ================================
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] }
});

app.use(cors());
app.use(express.json());

// Track online users
const onlineUsers = new Set();

// Helper: send full presence list
const broadcastPresence = () => {
  const list = Array.from(onlineUsers).map(uid => ({
    userId: uid,
    status: "online"
  }));
  io.emit("presence_update", list);
};

// ================================
// SOCKET EVENTS
// ================================
io.on("connection", (socket) => {
  console.log("🟢 User connected:", socket.id);

  // When frontend calls: socket.emit("user_online", { userId })
  socket.on("user_online", ({ userId }) => {
    if (!userId) return;
    onlineUsers.add(userId);
    socket.userId = userId;
    broadcastPresence();
  });

  // Frontend asks for full presence list
  socket.on("list_users_presence", () => {
    broadcastPresence();
  });

  // User joins a chat room
  socket.on("join_room", (chatId) => {
    socket.join(chatId);
    console.log(`➡️ User ${socket.id} joined chat ${chatId}`);
  });

  // Real-time message
  socket.on("send_message", (data) => {
    // Emit only to the room
    io.to(data.chat_id).emit("receive_message", {
      ...data,
      created_at: new Date().toISOString()
    });
  });

  // Disconnect
  socket.on("disconnect", () => {
    console.log("🔴 User disconnected:", socket.id);
    if (socket.userId) {
      onlineUsers.delete(socket.userId);
      broadcastPresence();
    }
  });
});

// ================================
// API ROUTES
// ================================

// Health check
app.get("/", (req, res) => {
  res.send(`
    <h1>🔥 Nexus Chat API is LIVE</h1>
    <p>Online users: ${onlineUsers.size}</p>
  `);
});

// Get all users except current
app.get("/users/:id", async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query(
      "SELECT id, name, email FROM users WHERE id != $1 ORDER BY name ASC",
      [id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Fetch users error:", err);
    res.status(500).json([]);
  }
});

// Register user
app.post("/register", async (req, res) => {
  const { name, email, password } = req.body;
  try {
    const result = await pool.query(
      `INSERT INTO users (name, email, password)
       VALUES ($1, $2, $3)
       RETURNING id, name, email`,
      [name, email.toLowerCase(), password]
    );
    res.json({ success: true, user: result.rows[0] });
  } catch (err) {
    console.error("Register error:", err);
    if (err.code === "23505") {
      return res.status(400).json({ success: false, error: "Email already used" });
    }
    res.status(500).json({ success: false, error: "Registration failed" });
  }
});

// Login user
app.post("/login", async (req, res) => {
  const { email, password } = req.body;
  try {
    const result = await pool.query(
      "SELECT id, name, email FROM users WHERE email = $1 AND password = $2",
      [email.toLowerCase(), password]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, error: "Invalid email or password" });
    }

    res.json({ success: true, user: result.rows[0] });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ success: false, error: "Login failed" });
  }
});

// Create OR Get Chat ID
app.post("/create-chat", async (req, res) => {
  const { user1, user2 } = req.body;

  try {
    const existing = await pool.query(
      `SELECT * FROM chats
       WHERE (user1 = $1 AND user2 = $2)
          OR (user1 = $2 AND user2 = $1)`,
      [user1, user2]
    );

    if (existing.rows.length > 0) {
      return res.json({ chat: existing.rows[0], existed: true });
    }

    const result = await pool.query(
      "INSERT INTO chats (user1, user2) VALUES ($1, $2) RETURNING *",
      [user1, user2]
    );

    res.json({ chat: result.rows[0], existed: false });
  } catch (err) {
    console.error("Create chat error:", err);
    res.status(500).json({ error: "Failed to create chat" });
  }
});

// Save message to DB
app.post("/send-message", async (req, res) => {
  const { chat_id, sender, message } = req.body;

  if (!chat_id || !sender || !message) {
    return res.status(400).json({ error: "chat_id, sender, message required" });
  }

  try {
    const result = await pool.query(
      `INSERT INTO messages (chat_id, sender, message)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [chat_id, sender, message.trim()]
    );

    const msg = result.rows[0];

    // Emit realtime message
    io.to(chat_id).emit("receive_message", msg);

    res.json({ success: true, data: msg });
  } catch (err) {
    console.error("Send message error:", err);
    res.status(500).json({ error: "Failed to send message" });
  }
});

// Get messages of a chat
app.get("/messages/:chatId", async (req, res) => {
  const { chatId } = req.params;
  try {
    const result = await pool.query(
      "SELECT * FROM messages WHERE chat_id = $1 ORDER BY created_at ASC",
      [chatId]
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Fetch messages error:", err);
    res.status(500).json([]);
  }
});

// ================================
// START SERVER
// ================================
const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
  testDB();
  console.log(`🔥 Nexus Chat running at http://localhost:${PORT}`);
  console.log("WebSocket ready ✔");
});
