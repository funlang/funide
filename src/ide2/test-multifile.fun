// IDE2 multi-file smoke test. Run from the funide repository root:
//
//   ../fun/fun/funcmd-ide2 src/ide2/test-multifile.fun
//
// A breakpoint is set on a file loaded through `use`, using a relative path
// spelling. It must resolve to the module's absolute path and stop there.

use 'lib-os.fun';

var src = `use 'test-include.fun';
var v = mul2(21);
?. 'v=' & v;
`;

// `./` and a path relative to the process cwd exercise normalization.
var bpPath = './src/ide2/test-include.fun';
var bps = bpPath & 9.toChar() & 3 & 10.toChar();
var w = 'Worker'.debug(src, 'src/ide2/test-multifile-main.fun', '', '', bps);

var st = '';
var finished = false;
var hits = 0;
var hitFile = '';

while not finished do
  var ev = w.dbgPoll();
  if ev <> '' then
    for line in ev.match(/[^\r\n]++/g) do
      ?. line;
      var o = line.getJson();
      if o <> nil and o.type = 'paused' then
        hits += 1;
        hitFile = o.file;
        w.dbgCmd('continue');
      end if;
    end do;
  end if;
  st = w.dbgState();
  if st = 'done' or st = 'error' or st = 'stopped' then
    finished = true;
  end if;
  sleep(5);
end do;

?. 'state=' & st & ' hits=' & hits & ' file=' & hitFile;
var e = w.error();
if e <> nil then
  ?. 'worker error: ' & e;
end if;
if hits <> 1 then raise 'expected one breakpoint hit, got ' & hits; end if;
if hitFile.subpos('test-include.fun') < 0 then
  raise 'breakpoint landed in the wrong file: ' & hitFile;
end if;
if st <> 'done' then raise 'worker did not finish: ' & st; end if;
?. 'IDE2 multi-file: OK';
