output "address" {
  description = "The server's web address, without a slash at the end."
  value       = trimsuffix(aws_lambda_function_url.server.function_url, "/")
}

output "function" {
  value = aws_lambda_function.server.function_name
}
