variable "region" {
  description = "AWS region. Mumbai is closest to Tamil Nadu."
  type        = string
  default     = "ap-south-1"
}

variable "ai_questions_per_day" {
  description = "Our own ceiling on AI questions, kept below Cloudflare's free daily allowance."
  type        = number
  default     = 250
}

variable "alert_email" {
  description = "Where AWS writes if this ever starts to cost money. Leave empty for no alert."
  type        = string
  default     = ""
}
