/// What an emailed 6-digit code confirms.
enum EmailCodePurpose {
  /// The email of a new account.
  signUp,

  /// The email a stored guest session adds to become an account.
  guestUpgrade,

  /// Ownership of the account whose password is being reset.
  passwordReset,
}
