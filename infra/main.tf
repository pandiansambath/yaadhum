data "aws_caller_identity" "me" {}
data "aws_partition" "this" {}

locals {
  name   = "yaadhum"
  params = "arn:${data.aws_partition.this.partition}:ssm:${var.region}:${data.aws_caller_identity.me.account_id}:parameter/yaadhum/*"
}

# ---------- Storage: one small table ----------
# Provisioned at 10/10 because the always-free allowance covers provisioned capacity (25/25), not on-demand.
resource "aws_dynamodb_table" "store" {
  name           = local.name
  billing_mode   = "PROVISIONED"
  read_capacity  = 10
  write_capacity = 10
  hash_key       = "pk"

  attribute {
    name = "pk"
    type = "S"
  }

  ttl {
    attribute_name = "ttl"
    enabled        = true
  }
}

# ---------- Code ----------
# deploy.sh gathers the files into build/server first: the code, both pages, the app's data.js and the APK.
data "archive_file" "server" {
  type        = "zip"
  source_dir  = "${path.module}/build/server"
  output_path = "${path.module}/build/server.zip"
}

# ---------- Permissions: read its own four keys, use its own table, write its own log ----------
data "aws_iam_policy_document" "trust_lambda" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

data "aws_iam_policy_document" "server" {
  statement {
    actions   = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"]
    resources = [aws_dynamodb_table.store.arn]
  }
  statement {
    actions   = ["ssm:GetParameters"]
    resources = [local.params]
  }
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.server.arn}:*"]
  }
}

resource "aws_iam_role" "server" {
  name               = "${local.name}-server"
  assume_role_policy = data.aws_iam_policy_document.trust_lambda.json
}

resource "aws_iam_role_policy" "server" {
  name   = "own-things-only"
  role   = aws_iam_role.server.id
  policy = data.aws_iam_policy_document.server.json
}

resource "aws_cloudwatch_log_group" "server" {
  name              = "/aws/lambda/${local.name}"
  retention_in_days = 14
}

# ---------- The server ----------
resource "aws_lambda_function" "server" {
  function_name    = local.name
  role             = aws_iam_role.server.arn
  runtime          = "python3.13"
  architectures    = ["arm64"]
  handler          = "handler.handler"
  filename         = data.archive_file.server.output_path
  source_code_hash = data.archive_file.server.output_base64sha256
  memory_size      = 256
  timeout          = 60

  environment {
    variables = {
      TABLE        = aws_dynamodb_table.store.name
      PARAM_PREFIX = "/yaadhum/"
      AI_PER_DAY   = tostring(var.ai_questions_per_day)
    }
  }

  depends_on = [aws_cloudwatch_log_group.server, aws_iam_role_policy.server]
}

resource "aws_lambda_function_url" "server" {
  function_name      = aws_lambda_function.server.function_name
  authorization_type = "NONE" # the family code is checked in handler.py

  cors {
    allow_origins  = ["https://com.yaadhum.app"]
    allow_methods  = ["GET", "POST", "PUT"]
    allow_headers  = ["content-type", "x-yaadhum-code"]
    expose_headers = ["x-yaadhum"]
    max_age        = 86400
  }
}

# Function URLs created since October 2025 need both of these.
resource "aws_lambda_permission" "url" {
  statement_id           = "PublicUrl"
  function_name          = aws_lambda_function.server.function_name
  action                 = "lambda:InvokeFunctionUrl"
  principal              = "*"
  function_url_auth_type = "NONE"
}

resource "aws_lambda_permission" "url_invoke" {
  statement_id             = "PublicUrlInvoke"
  function_name            = aws_lambda_function.server.function_name
  action                   = "lambda:InvokeFunction"
  principal                = "*"
  invoked_via_function_url = true
}

# ---------- Every night at 3:17, fetch new videos from the chosen channels ----------
data "aws_iam_policy_document" "trust_scheduler" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.me.account_id]
    }
  }
}

resource "aws_iam_role" "night" {
  name               = "${local.name}-night"
  assume_role_policy = data.aws_iam_policy_document.trust_scheduler.json
}

resource "aws_iam_role_policy" "night" {
  name = "start-server"
  role = aws_iam_role.night.id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "lambda:InvokeFunction", Resource = aws_lambda_function.server.arn }]
  })
}

resource "aws_scheduler_schedule" "night" {
  name                         = "${local.name}-new-videos"
  schedule_expression          = "cron(17 3 * * ? *)"
  schedule_expression_timezone = "Asia/Kolkata"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_lambda_function.server.arn
    role_arn = aws_iam_role.night.arn
    input    = jsonencode({ job = "refresh" })
    retry_policy {
      maximum_retry_attempts = 2
    }
  }
}

# ---------- Tell us if it ever costs anything ----------
resource "aws_budgets_budget" "watch" {
  count        = var.alert_email == "" ? 0 : 1
  name         = local.name
  budget_type  = "COST"
  limit_amount = "1"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 10 # ten US cents
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.alert_email]
  }
}
