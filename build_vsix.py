#!/usr/bin/env python3
"""Dong goi extension thanh .vsix (zip OPC) ma khong can npm/vsce.
   python build_vsix.py      -> omron-cxt-<version>.vsix canh file nay
Cai: code --install-extension omron-cxt-<version>.vsix
"""
import json
import os
import zipfile
from xml.sax.saxutils import escape

HERE = os.path.dirname(os.path.abspath(__file__))
FILES = [
    'package.json', 'extension.js', 'language-configuration.json', 'README.md',
    'syntaxes/cxt.tmLanguage.json',
    'lib/cxt.js', 'lib/ladder.js', 'lib/instructions.js', 'lib/webmodel.js',
    'media/ladder.css', 'media/ladder-view.js',
]
TYPES = {'.json': 'application/json', '.js': 'application/javascript', '.md': 'text/markdown',
         '.css': 'text/css', '.vsixmanifest': 'text/xml'}


def main():
    pkg = json.load(open(os.path.join(HERE, 'package.json'), encoding='utf-8'))
    name, ver, pub = pkg['name'], pkg['version'], pkg['publisher']
    manifest = '''<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="{name}" Version="{ver}" Publisher="{pub}" />
    <DisplayName>{disp}</DisplayName>
    <Description xml:space="preserve">{desc}</Description>
    <Tags>{tags}</Tags>
    <Categories>{cats}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="{engine}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace" />
      <Property Id="Microsoft.VisualStudio.Code.LocalizedLanguages" Value="" />
      <Property Id="Microsoft.VisualStudio.Services.GitHubFlavoredMarkdown" Value="true" />
    </Properties>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code"/>
  </Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
  </Assets>
</PackageManifest>
'''.format(name=escape(name), ver=escape(ver), pub=escape(pub), disp=escape(pkg['displayName']),
           desc=escape(pkg['description']), tags=escape(','.join(pkg.get('keywords', []))),
           cats=escape(','.join(pkg.get('categories', []))), engine=escape(pkg['engines']['vscode']))
    exts = sorted({os.path.splitext(f)[1] for f in FILES} | {'.vsixmanifest'})
    ctypes = ('<?xml version="1.0" encoding="utf-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
              + ''.join('<Default Extension="%s" ContentType="%s"/>' % (e, TYPES[e]) for e in exts) + '</Types>\n')
    out = os.path.join(HERE, '%s-%s.vsix' % (name, ver))
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', ctypes)
        z.writestr('extension.vsixmanifest', manifest)
        for f in FILES:
            z.write(os.path.join(HERE, f), 'extension/' + f)
    print('Da ghi %s (%d file, %d byte)' % (out, len(FILES), os.path.getsize(out)))


if __name__ == '__main__':
    main()
