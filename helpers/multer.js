const fs = require("fs");
const path = require("path");
const multer = require("multer");

const UPLOAD_ROOT = path.join(__dirname, "../public/uploads");
const MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

// Upload folders are not in git, so create them on start-up.
for (const dir of ["busimage/resized", "ownerAvatar/resized"]) {
  fs.mkdirSync(path.join(UPLOAD_ROOT, dir), { recursive: true });
}

const storageFor = (folder) =>
  multer.diskStorage({
    destination: (req, file, cb) => cb(null, path.join(UPLOAD_ROOT, folder)),
    filename: (req, file, cb) => {
      const ext = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" }[file.mimetype] || ".img";
      cb(null, `${file.fieldname}-${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
    },
  });

const imageOnly = (req, file, cb) => {
  if (IMAGE_TYPES.includes(file.mimetype)) return cb(null, true);
  const err = new Error("Only JPEG, PNG or WebP images are allowed.");
  err.status = 400;
  return cb(err);
};

const upload = (folder, field) =>
  multer({ storage: storageFor(folder), fileFilter: imageOnly, limits: { fileSize: MAX_BYTES, files: 1 } }).single(field);

exports.uploadBusImage = upload("busimage", "image");
exports.uploadOwnerAvatar = upload("ownerAvatar", "photo");
