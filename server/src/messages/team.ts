export const TeamMessages = {
  NO_SUCH_PERSON: "No such person.",
  LAST_ADMIN: "This is the last admin. Make someone else an admin first.",
  NOT_YOUR_OWN_ROLE: "You cannot change your own role. Ask another admin.",
  alreadyOnTeam: (email: string) => `${email} is already on the team.`,
  alreadyInvited: (email: string) => `${email} is already invited. Press Resend.`,
  inviteNotSent: (email: string, reason: string) => `${email} is on the list, but the invite email did not go out: ${reason} Press Resend.`,
  PLEASE_TRY_AGAIN: "Please try again.",
  ONLY_INVITED_CAN_BE_RESENT: "Only an Invited person can be sent the invite again.",
  INVITE_JUST_SENT: "An invite went out less than a minute ago. Wait a minute, then try again.",
} as const;
