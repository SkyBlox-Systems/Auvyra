import { Download, Heart, MessageCircle, MonitorSmartphone } from "lucide-react";
import type { AccountBenefit } from "@/components/station/account-shell";

/** Only what this station really offers, so nobody signs up for something that is switched off. */
export function accountBenefits(features: { shoutouts: boolean; comments: boolean; likes: boolean }): AccountBenefit[] {
  return [
    { icon: Heart, title: "Keep your favorites", text: features.likes ? "Save shows and presenters, and every track you like, in one place." : "Save your favorite shows and presenters in one place." },
    { icon: MonitorSmartphone, title: "Take it with you", text: "Sign in on your phone or computer and everything is there." },
    ...(features.shoutouts || features.comments ? [{ icon: MessageCircle, title: "Join in faster", text: "Your name is filled in when you send a message." }] : []),
    { icon: Download, title: "Your data stays yours", text: "Download it or delete your account whenever you like." },
  ];
}
