import { PHPResponse, type PHP, type PHPRunOptions } from "@php-wasm/universal";

/**
 * Runs PHP code to the end, as `PHP.run()` did before Playground deprecated it for the streamed
 * form: the whole response, and an error when PHP exits with a non-zero code.
 */
export async function phpRun(php: PHP, options: PHPRunOptions): Promise<PHPResponse> {
  const r = await PHPResponse.fromStreamedResponse(await php.runStream(options));
  if (r.exitCode !== 0) {
    throw Object.assign(new Error(`PHP exited with code ${r.exitCode}.\n\n${r.text}\n${r.errors}`.trim()), { response: r });
  }
  return r;
}
