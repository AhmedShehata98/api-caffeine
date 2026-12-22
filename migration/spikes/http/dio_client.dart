// Runs scenarios.json through Dio configured like lib/core/network/dio_provider.dart.
// Usage: dart run migration/spikes/http/dio_client.dart <baseUrl> <out.json> [--proxy host:port]
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:dio/io.dart';

Future<void> main(List<String> args) async {
  final base = args[0];
  final out = args[1];
  final proxyIdx = args.indexOf('--proxy');
  final proxy = proxyIdx >= 0 ? args[proxyIdx + 1] : null;
  final only = args.contains('--only') ? args[args.indexOf('--only') + 1] : null;
  final scenarios = (jsonDecode(File('migration/spikes/http/scenarios.json').readAsStringSync()) as List)
      .cast<Map<String, dynamic>>();
  final results = <Map<String, Object?>>[];

  for (final s in scenarios) {
    if (only != null && s['name'] != only) continue;
    final timeout = Duration(milliseconds: (s['timeoutMs'] as int?) ?? 30000);
    final dio = Dio(
      BaseOptions(
        connectTimeout: timeout,
        receiveTimeout: timeout,
        followRedirects: (s['followRedirects'] as bool?) ?? true,
        responseType: ResponseType.bytes,
        validateStatus: (_) => true,
      ),
    );
    if (proxy != null) {
      dio.httpClientAdapter = IOHttpClientAdapter(
        createHttpClient: () => HttpClient()..findProxy = (_) => 'PROXY $proxy',
      );
    }
    final url = Uri.parse((s['url'] as String?) ?? '$base${s['path']}');
    final sw = Stopwatch()..start();
    final r = <String, Object?>{'name': s['name']};
    try {
      final res = await dio.requestUri<List<int>>(
        url,
        data: s['body'],
        options: Options(
          method: s['method'] as String,
          headers: (s['headers'] as Map?)?.cast<String, dynamic>(),
        ),
      );
      final bytes = res.data ?? const <int>[];
      r['kind'] = 'response';
      r['status'] = res.statusCode;
      r['reason'] = res.statusMessage;
      r['finalUrl'] = res.realUri.toString();
      r['redirects'] = res.redirects.length;
      r['headers'] = [
        for (final e in res.headers.map.entries) [e.key, e.value],
      ];
      r['bodyLength'] = bytes.length;
      final text = utf8.decode(bytes, allowMalformed: true);
      r['bodyText'] = text.length > 200 ? text.substring(0, 200) : text;
      if ((res.headers.value('content-type') ?? '').contains('json') && bytes.isNotEmpty) {
        r['echo'] = jsonDecode(text);
      }
    } on DioException catch (e) {
      r['kind'] = 'error';
      r['errorType'] = e.type.name;
      r['error'] = '${e.error}'.split('\n').first;
    } on Object catch (e) {
      r['kind'] = 'error';
      r['errorType'] = 'other';
      r['error'] = '$e';
    }
    r['elapsedMs'] = sw.elapsedMilliseconds;
    results.add(r);
    dio.close(force: true);
  }
  File(out).writeAsStringSync(const JsonEncoder.withIndent('  ').convert(results));
  stdout.writeln('wrote ${results.length} results to $out');
}
