const router = require("express").Router();

const {
  bookingById,
  getOwnerBookings,
  getUserBookings,
  changeVerificationStatus,
  postUserBooking,
  postSold,
  deleteBooking,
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
router.post("/sold/:busSlug", requireOwnerSignin, isPoster, postSold);
router.patch("/:bookingId", requireOwnerSignin, isBookingOwner, changeVerificationStatus);
router.delete("/:bookingId", requireOwnerSignin, isBookingOwner, deleteBooking);

router.param("busSlug", busBySlug);
router.param("bookingId", bookingById);

module.exports = router;
