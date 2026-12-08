export type TwoFactorSetupData = {
  setup_token: string;
  secret: string;
  manual_key: string;
  otpauth_url: string;
  qr_code: string;
  issuer: string;
  account_name: string;
  expires_at: string;
};

export type TwoFactorStatusData = {
  enabled: boolean;
  method?: string;
  enabled_at?: string;
  last_used_at?: string;
  recovery_codes_total: number;
  recovery_codes_remaining: number;
  issuer: string;
  account_name: string;
  step_up_expires_at?: string;
};
