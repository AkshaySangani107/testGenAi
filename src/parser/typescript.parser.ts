import { Project, SourceFile, ClassDeclaration } from 'ts-morph';
import { BadRequestException } from '@nestjs/common';

export interface ParsedMethod {
  name: string;
  parameters: { name: string; type: string }[];
  returnType: string;
  isAsync: boolean;
  decorators: string[];
}

export interface ParsedClass {
  className: string;
  methods: ParsedMethod[];
  injectedDependencies: string[];
}

/**
 * Shared low-memory ts-morph Project instance (noLib avoids loading ~150MB of
 * default TypeScript declaration files on memory-constrained containers).
 */
const sharedProject = new Project({
  useInMemoryFileSystem: true,
  skipAddingFilesFromTsConfig: true,
  compilerOptions: {
    noLib: true,
    skipLibCheck: true,
    skipDefaultLibCheck: true,
  },
});

export function parseTypeScriptFile(fileContent: string): ParsedClass {
  const sourceFile: SourceFile = sharedProject.createSourceFile(
    `temp-${Date.now()}-${Math.random().toString(36).slice(2)}.ts`,
    fileContent,
    { overwrite: true },
  );

  try {
    const classes = sourceFile.getClasses();
    if (classes.length === 0) {
      throw new BadRequestException('No class found in provided file');
    }

    const cls: ClassDeclaration = classes[0];

    const constructor = cls.getConstructors()[0];
    const injectedDependencies = constructor
      ? constructor
          .getParameters()
          .map((p) => p.getTypeNode()?.getText() || 'unknown')
      : [];

    const methods: ParsedMethod[] = cls.getMethods().map((method) => {
      const isAsync = method.isAsync();
      return {
        name: method.getName(),
        parameters: method.getParameters().map((p) => ({
          name: p.getName(),
          type: p.getTypeNode()?.getText() || 'unknown',
        })),
        returnType:
          method.getReturnTypeNode()?.getText() ||
          (isAsync ? 'Promise<unknown>' : 'unknown'),
        isAsync,
        decorators: method.getDecorators().map((d) => d.getName()),
      };
    });

    return {
      className: cls.getName() || 'UnknownClass',
      methods,
      injectedDependencies,
    };
  } finally {
    sharedProject.removeSourceFile(sourceFile);
  }
}
