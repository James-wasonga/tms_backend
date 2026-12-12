const { validationResult, check } = require("express-validator");

const report = (firstOnly = false) => (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const messages = errors.array().map((e) => e.msg);
    return res.status(400).json({ status: "FAILED", error: firstOnly ? messages[0] : messages });
  }
  next();
};

const strongPassword = (field) =>
  check(field)
    .isString()
    .withMessage("Password is required")
    .isLength({ min: 8, max: 128 })
    .withMessage("Password must be at least 8 characters")
    .matches(/\d/)
    .withMessage("Password must contain at least one number");

const name = check("name")
  .isString()
  .withMessage("Name is required")
  .trim()
  .isLength({ min: 2, max: 50 })
  .withMessage("Name must be between 2 and 50 characters");

const email = check("email")
  .isString()
  .withMessage("Email is required")
  .trim()
  .isEmail()
  .withMessage("Email must be a valid email address");

exports.userSignupValidator = [name, email, strongPassword("password"), report()];

exports.ownerSignupValidator = [
  name,
  email,
  strongPassword("password"),
  check("phone").notEmpty().withMessage("Phone is required"),
  check("citizenshipNumber").isString().trim().notEmpty().withMessage("ID number is required"),
  report(),
];

exports.passwordResetValidator = [strongPassword("newPassword"), report(true)];

exports.passwordChangeValidator = [strongPassword("new_password"), report(true)];
