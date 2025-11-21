// backend/db.js
import pkg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pkg;

// Create a connection pool for Neon
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false, // Neon requires SSL
  },
});

// Simple test function
export const testDB = async () => {
  try {
    const res = await pool.query('SELECT NOW()');
    console.log("✅ Database Connected:", res.rows[0]);
  } catch (err) {
    console.error("❌ Database Connection Error:", err);
  }
};

export default pool;
