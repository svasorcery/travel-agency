const { PassThrough, Readable, Writable } = require('node:stream');
const tar = require('tar-upstream');

function create(options, files) {
  if (options.sync) return tar.createSync(options, files);
  const result = tar.create(options, files);
  return result instanceof ReadableStream ? Readable.fromWeb(result) : result;
}

function extract(options, files) {
  if (options.sync) return tar.extractSync(options, files);
  if (options.file != null || options.f != null || options.input != null) {
    return tar.extract(options, files);
  }

  const input = new PassThrough();
  const extracted = tar.extract({ ...options, input: input.iterator({ destroyOnReturn: false }) }, files).then(() => {
    // The parser can reach the archive terminator before the producer reaches EOF.
    input.resume();
  });
  const sink = new Writable({
    write(chunk, encoding, done) {
      input.write(chunk, encoding, done);
    },
    final(done) {
      input.end();
      extracted.then(() => done(), done);
    },
    destroy(error, done) {
      input.destroy();
      extracted.then(
        () => done(error),
        () => done(error),
      );
    },
  });
  extracted.catch((error) => sink.destroy(error));
  sink.once('pipe', (source) => {
    const forwardError = (error) => sink.destroy(error);
    const forwardClose = () => {
      if (!sink.writableEnded) sink.destroy(new Error('Tar input closed before end'));
    };
    source.once('error', forwardError);
    source.once('close', forwardClose);
    sink.once('close', () => {
      source.removeListener('error', forwardError);
      source.removeListener('close', forwardClose);
    });
  });
  // pacote waits for the legacy extraction stream's end event.
  sink.once('finish', () => sink.emit('end'));
  return sink;
}

module.exports = { ...tar, create, c: create, extract, x: extract };
