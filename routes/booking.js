const router = require("express").Router();

const {
  bookingById,
  getOwnerBookings,
  getUserBookings,
  changeVerificationStatus,
  postUserBooking,
  postSold,
  deleteBooking,
  cancelBooking,
  getBusManifest,
  lookupBooking,
  getAllBookings
} = require("../controllers/booking");

const { requireUserSignin } = require("../controllers/auth-user");
const {
  requireOwnerSignin,
  isBookingOwner,
  isPoster,
  requireSuperadminSignin
} = require("../controllers/auth-owner");
const { busBySlug } = require("../controllers/bus");

// Passengers
router.get("/my", requireUserSignin, getUserBookings);
router.post("/", requireUserSignin, postUserBooking);

// Operators
router.get("/owner", requireOwnerSignin, getOwnerBookings);
router.get("/all", requireSuperadminSignin, getAllBookings);
router.get("/lookup/:code", requireOwnerSignin, lookupBooking);
router.get("/bus/:busSlug", requireOwnerSignin, isPoster, getBusManifest);
router.post("/sold/:busSlug", requireOwnerSignin, isPoster, postSold);
router.post("/:bookingId/cancel", requireOwnerSignin, isBookingOwner, cancelBooking);
router.patch("/:bookingId", requireOwnerSignin, isBookingOwner, changeVerificationStatus);
router.delete("/:bookingId", requireOwnerSignin, isBookingOwner, deleteBooking);

router.param("busSlug", busBySlug);
router.param("bookingId", bookingById);

module.exports = router;
