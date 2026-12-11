require("dotenv").config({ quiet: true });

const { connect } = require("./db");

// Stop early, with a clear message, if the secret key is missing.
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
  console.error(
    "JWT_SECRET is missing. In server/, copy .env.example to .env and set JWT_SECRET to a long random text."
  );
  process.exit(1);
}

const app = require("./app");

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(
    "admin email set:", !!process.env.ADMIN_EMAIL,
    "| admin password set:", !!process.env.ADMIN_PASSWORD
  );
});
connect()
  .then(() => {
    app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error("Could not connect to MongoDB:", err);
    process.exit(1);
  });
