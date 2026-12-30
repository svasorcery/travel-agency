// html-webpack-plugin loads CommonJS and awaits minify(). HTML Minifier combines
// the two legacy type flags, so only remove both when both were requested.
exports.minify = async (html, { removeScriptTypeAttributes, removeStyleLinkTypeAttributes, ...options } = {}) => {
  const { minify } = await import('html-minifier');
  if (removeScriptTypeAttributes && removeStyleLinkTypeAttributes) options.removeDefaultTypeAttributes = true;
  return minify(html, options);
};
