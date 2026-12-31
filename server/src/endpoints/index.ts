import healthCheck from "@/endpoints/health/check";
import healthLive from "@/endpoints/health/live";
import webhookResend from "@/endpoints/webhook/resend";
import authSignIn from "@/endpoints/auth/sign-in";
import authRefresh from "@/endpoints/auth/refresh";
import authSignOut from "@/endpoints/auth/sign-out";
import authLink from "@/endpoints/auth/link";
import authForgotPassword from "@/endpoints/auth/forgot-password";
import authSetPassword from "@/endpoints/auth/set-password";
import authJoin from "@/endpoints/auth/join";
import clientLinkPage from "@/endpoints/client-link/page";
import authMe from "@/endpoints/auth/me";
import proposalList from "@/endpoints/proposal/list";
import proposalCreate from "@/endpoints/proposal/create";
import proposalFindExisting from "@/endpoints/proposal/find-existing";
import proposalGet from "@/endpoints/proposal/get";
import proposalUpdate from "@/endpoints/proposal/update";
import proposalDuplicate from "@/endpoints/proposal/duplicate";
import proposalArchive from "@/endpoints/proposal/archive";
import proposalRestore from "@/endpoints/proposal/restore";
import proposalAssignOwner from "@/endpoints/proposal/assign-owner";
import proposalListSalespeople from "@/endpoints/proposal/list-salespeople";
import materialListProposal from "@/endpoints/material/list-proposal";
import materialListForm from "@/endpoints/material/list-form";
import materialAddText from "@/endpoints/material/add-text";
import materialGetText from "@/endpoints/material/get-text";
import materialEditText from "@/endpoints/material/edit-text";
import materialStartUpload from "@/endpoints/material/start-upload";
import materialFinishUpload from "@/endpoints/material/finish-upload";
import materialRemove from "@/endpoints/material/remove";
import materialDownload from "@/endpoints/material/download";
import intakeReadNotes from "@/endpoints/intake/read-notes";
import draftGet from "@/endpoints/draft/get";
import draftWrite from "@/endpoints/draft/write";
import draftRegenerateSection from "@/endpoints/draft/regenerate-section";
import draftKeepSuggestion from "@/endpoints/draft/keep-suggestion";
import draftDiscardSuggestion from "@/endpoints/draft/discard-suggestion";
import draftEditText from "@/endpoints/draft/edit-text";
import draftMarkApproachChecked from "@/endpoints/draft/mark-approach-checked";
import draftClientView from "@/endpoints/draft/client-view";
import draftListVersions from "@/endpoints/draft/list-versions";
import reviewReviewerChoices from "@/endpoints/review/reviewer-choices";
import reviewGet from "@/endpoints/review/get";
import reviewSubmit from "@/endpoints/review/submit";
import reviewApprove from "@/endpoints/review/approve";
import reviewRequestChanges from "@/endpoints/review/request-changes";
import reviewWithdraw from "@/endpoints/review/withdraw";
import reviewSwap from "@/endpoints/review/swap";
import clientLinkGet from "@/endpoints/client-link/get";
import clientLinkSwitch from "@/endpoints/client-link/switch";
import sendingSend from "@/endpoints/sending/send";
import sendingSettle from "@/endpoints/sending/settle";
import sendingGet from "@/endpoints/sending/get";
import noticeList from "@/endpoints/notice/list";
import noticeMarkRead from "@/endpoints/notice/mark-read";
import activityList from "@/endpoints/activity/list";
import reportAiSpend from "@/endpoints/report/ai-spend";
import dashboardGet from "@/endpoints/dashboard/get";
import healthReport from "@/endpoints/health/report";
import healthStatus from "@/endpoints/health/status";
import teamList from "@/endpoints/team/list";
import teamInvite from "@/endpoints/team/invite";
import teamResendInvite from "@/endpoints/team/resend-invite";
import teamChangeRole from "@/endpoints/team/change-role";
import teamRevoke from "@/endpoints/team/revoke";

// Every route the server has, in the order it is registered.
/** No login, and above the JSON parser. */
export const publicHealth = [
  healthCheck,
  healthLive,
];

/** No login; above the JSON parser, as the signature is checked on the raw body. */
export const webhooks = [
  webhookResend,
];

/** No login. */
export const publicRoutes = [
  authSignIn,
  authRefresh,
  authSignOut,
  authLink,
  authForgotPassword,
  authSetPassword,
  authJoin,
  clientLinkPage,
];

/** Behind requireUser; /team is also behind the admin check. */
export const privateRoutes = [
  authMe,
  proposalList,
  proposalCreate,
  proposalFindExisting,
  proposalGet,
  proposalUpdate,
  proposalDuplicate,
  proposalArchive,
  proposalRestore,
  proposalAssignOwner,
  proposalListSalespeople,
  materialListProposal,
  materialListForm,
  ...materialAddText,
  ...materialGetText,
  ...materialEditText,
  ...materialStartUpload,
  ...materialFinishUpload,
  ...materialRemove,
  materialDownload,
  intakeReadNotes,
  draftGet,
  draftWrite,
  draftRegenerateSection,
  draftKeepSuggestion,
  draftDiscardSuggestion,
  draftEditText,
  draftMarkApproachChecked,
  draftClientView,
  draftListVersions,
  reviewReviewerChoices,
  reviewGet,
  reviewSubmit,
  reviewApprove,
  reviewRequestChanges,
  reviewWithdraw,
  reviewSwap,
  clientLinkGet,
  clientLinkSwitch,
  sendingSend,
  sendingSettle,
  sendingGet,
  noticeList,
  noticeMarkRead,
  activityList,
  reportAiSpend,
  dashboardGet,
  healthReport,
  healthStatus,
  teamList,
  teamInvite,
  teamResendInvite,
  teamChangeRole,
  teamRevoke,
];
